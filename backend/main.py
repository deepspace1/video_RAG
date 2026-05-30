import os
import json
import re
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Dict, Optional
from sse_starlette.sse import EventSourceResponse
from dotenv import load_dotenv

# Load environment variables from .env
load_dotenv()

from scraper import extract_metadata_and_transcript, clean_url, is_youtube, is_instagram, chunk_segments
from rag_service import RAGService

app = FastAPI(title="Video RAG Chatbot API")

# Configure CORS for local React/Vite development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins for the dev submission
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Persistent JSON Cache for processed video metadata
CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "video_cache.json")

# Initialize RAG Service
# Create after load_dotenv so that it detects GOOGLE_API_KEY correctly
rag_service = RAGService()


class ManualMetadata(BaseModel):
    title: str
    creator: str
    follower_count: int
    views: int
    likes: int
    comments: int
    duration: int
    hashtags: List[str]
    transcript: str


class ProcessRequest(BaseModel):
    video_a_url: str
    video_b_url: str
    manual_a: Optional[ManualMetadata] = None
    manual_b: Optional[ManualMetadata] = None


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    query: str
    chat_history: List[ChatMessage]


def load_cached_videos() -> Dict:
    """Helper to load processed video metadata from local JSON cache."""
    if os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r") as f:
                return json.load(f)
        except Exception as e:
            print(f"Error loading cache file: {e}")
    return {}


def save_cached_videos(data: Dict):
    """Helper to save processed video metadata to local JSON cache."""
    try:
        with open(CACHE_FILE, "w") as f:
            json.dump(data, f, indent=2)
    except Exception as e:
        print(f"Error saving to cache file: {e}")


from datetime import datetime

def process_manual_override(url: str, video_id: str, manual: ManualMetadata) -> dict:
    """Helper to convert manual user input into standard structured metadata and chunks."""
    # Split transcript into sentences
    sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', manual.transcript) if s.strip()]
    segments = []
    current_time = 0.0
    for s in sentences:
        word_count = len(s.split())
        duration = max(2.0, word_count / 2.5) # estimate 2.5 words per second
        segments.append({
            "text": s,
            "start": current_time,
            "duration": duration
        })
        current_time += duration
        
    chunks = chunk_segments(segments, video_id, url, manual.title)
    engagement_rate = round(((manual.likes + manual.comments) / max(1, manual.views)) * 100, 2)
    
    return {
        "video_id": video_id,
        "url": url,
        "title": manual.title,
        "description": manual.title,
        "creator": manual.creator,
        "follower_count": manual.follower_count,
        "views": manual.views,
        "likes": manual.likes,
        "comments": manual.comments,
        "engagement_rate": engagement_rate,
        "upload_date": datetime.now().strftime("%Y-%m-%d"),
        "duration": manual.duration,
        "hashtags": manual.hashtags,
        "transcript": manual.transcript,
        "chunks": chunks
    }


@app.post("/api/process-videos")
async def process_videos(request: ProcessRequest):
    """
    Receives YouTube and Instagram Reel URLs, extracts metadata/transcripts,
    indexes them in ChromaDB, caches the metadata, and returns it.
    Supports manual overrides to bypass rate limits or scraping blocks.
    """
    url_a = request.video_a_url.strip()
    url_b = request.video_b_url.strip()
    
    if not url_a or not url_b:
        raise HTTPException(status_code=400, detail="Both video URLs are required.")
        
    # Enforce YouTube for A and Instagram for B (or vice versa, but we must have one of each)
    is_y_a = is_youtube(url_a)
    is_i_a = is_instagram(url_a)
    is_y_b = is_youtube(url_b)
    is_i_b = is_instagram(url_b)
    
    # We require one YouTube and one Instagram Reels
    if not ((is_y_a and is_i_b) or (is_i_a and is_y_b)):
        raise HTTPException(
            status_code=400,
            detail="Mandatory requirement: Provide one YouTube URL and one Instagram Reels URL."
        )
        
    # Assign labels: A is always YouTube, B is always Instagram Reels
    yt_url = url_a if is_y_a else url_b
    ig_url = url_b if is_i_b else url_a
    
    # Map manual inputs correctly
    manual_yt = request.manual_a if is_y_a else request.manual_b
    manual_ig = request.manual_b if is_i_b else request.manual_a
    
    try:
        # Extract YouTube
        if manual_yt:
            video_a_data = process_manual_override(yt_url, "A", manual_yt)
        else:
            video_a_data = extract_metadata_and_transcript(yt_url, "A")
        # Index YouTube into Vector DB
        rag_service.add_video_chunks(video_a_data["chunks"])
        
        # Extract Instagram
        if manual_ig:
            video_b_data = process_manual_override(ig_url, "B", manual_ig)
        else:
            video_b_data = extract_metadata_and_transcript(ig_url, "B")
        # Index Instagram into Vector DB
        rag_service.add_video_chunks(video_b_data["chunks"])
        
        # Save to cache file (exclude raw chunks/transcript segments to keep JSON small)
        cache_data = {
            "video_a": {k: v for k, v in video_a_data.items() if k not in ["chunks", "transcript_segments"]},
            "video_b": {k: v for k, v in video_b_data.items() if k not in ["chunks", "transcript_segments"]}
        }
        save_cached_videos(cache_data)
        
        return cache_data
    except Exception as e:
        print(f"Error processing videos: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to process videos: {str(e)}")


@app.get("/api/videos")
async def get_videos():
    """Returns the currently loaded video metadata."""
    cache = load_cached_videos()
    return cache


@app.post("/api/reset")
async def reset_session():
    """
    Clears the cached video metadata and removes video chunks from ChromaDB.
    """
    if os.path.exists(CACHE_FILE):
        try:
            os.remove(CACHE_FILE)
        except Exception as e:
            print(f"Error removing cache file: {e}")
            
    try:
        rag_service.clear_video_chunks("A")
        rag_service.clear_video_chunks("B")
    except Exception as e:
        print(f"Error clearing ChromaDB: {e}")
        
    return {"status": "success", "message": "Session reset successfully."}


@app.post("/api/chat")
async def chat(request: ChatRequest):
    """
    RAG Chat endpoint. Streams the response as Server-Sent Events (SSE).
    """
    cache = load_cached_videos()
    if not cache or "video_a" not in cache or "video_b" not in cache:
        raise HTTPException(status_code=400, detail="No videos have been processed yet. Process URLs first.")
        
    video_a = cache["video_a"]
    video_b = cache["video_b"]
    
    # Format chat history to list of dicts for LangChain
    history = [{"role": msg.role, "content": msg.content} for msg in request.chat_history]
    
    # Return EventSourceResponse for streaming SSE
    generator = rag_service.generate_chat_stream(request.query, history, video_a, video_b)
    return EventSourceResponse(generator)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
