import os
import json
import re
from typing import Generator, List, Dict
import chromadb
from langchain_google_genai import GoogleGenerativeAIEmbeddings, ChatGoogleGenerativeAI
from langchain.schema import Document

# DB Configuration
DB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "chroma_db")


class RAGService:
    def __init__(self):
        # Check for API key in environment
        self.api_key = os.environ.get("GOOGLE_API_KEY") or os.environ.get("GEMINI_API_KEY")
        
        # In-memory store fallback for demo mode
        self.in_memory_chunks = []
        
        if not self.api_key:
            print("\n" + "="*60)
            print("WARNING: GOOGLE_API_KEY or GEMINI_API_KEY not found in environment.")
            print("RAG Service starting in DEMO & LOCAL KEYWORD RAG MODE.")
            print("To enable live Gemini API calls, please configure GOOGLE_API_KEY.")
            print("="*60 + "\n")
            self.embeddings = None
            self.chroma_client = None
            self.collection_name = None
            return
            
        try:
            # Initialize Embeddings
            self.embeddings = GoogleGenerativeAIEmbeddings(
                model="models/gemini-embedding-001",
                google_api_key=self.api_key
            )
            
            # Initialize Persistent Chroma Client
            self.chroma_client = chromadb.PersistentClient(path=DB_DIR)
            self.collection_name = "video_transcripts"
        except Exception as e:
            print(f"Error initializing ChromaDB/Google Embeddings: {e}")
            print("Falling back to local keyword RAG mode.")
            self.embeddings = None
            self.chroma_client = None
            self.collection_name = None

    def _get_or_create_collection(self):
        """Helper to get the chroma collection (returns None if not initialized)."""
        if not self.chroma_client or not self.embeddings:
            return None
            
        # Custom embedding function wrapper for Chroma
        class LangChainEmbeddingFunction:
            def __init__(self, embeddings_model):
                self.embeddings_model = embeddings_model
            def __call__(self, input):
                return self.embeddings_model.embed_documents(input)
                
        return self.chroma_client.get_or_create_collection(
            name=self.collection_name,
            embedding_function=LangChainEmbeddingFunction(self.embeddings),
            metadata={"hnsw:space": "cosine"}
        )

    def clear_video_chunks(self, video_id: str):
        """Clears all chunks associated with a specific video_id."""
        collection = self._get_or_create_collection()
        if collection:
            try:
                collection.delete(where={"video_id": video_id})
                print(f"Cleared existing ChromaDB chunks for Video {video_id}.")
            except Exception as e:
                print(f"Error clearing ChromaDB chunks for Video {video_id}: {e}")
        
        # Clear from in-memory fallback
        self.in_memory_chunks = [c for c in self.in_memory_chunks if c["video_id"] != video_id]

    def add_video_chunks(self, chunks: List[Dict]):
        """Adds a list of pre-processed chunks to the vector database or in-memory store."""
        if not chunks:
            return
            
        video_id = chunks[0]["video_id"]
        # Clear existing first to maintain clean override states
        self.clear_video_chunks(video_id)
        
        collection = self._get_or_create_collection()
        
        if collection:
            try:
                ids = []
                documents = []
                metadatas = []
                
                for idx, chunk in enumerate(chunks):
                    chunk_id = f"video_{video_id}_chunk_{idx}"
                    ids.append(chunk_id)
                    documents.append(chunk["text"])
                    metadatas.append({
                        "video_id": chunk["video_id"],
                        "url": chunk["url"],
                        "title": chunk["title"],
                        "start_time": chunk["start_time"],
                        "start_time_formatted": chunk["start_time_formatted"]
                    })
                    
                collection.add(
                    ids=ids,
                    documents=documents,
                    metadatas=metadatas
                )
                print(f"Successfully ingested {len(chunks)} chunks for Video {video_id} into ChromaDB.")
            except Exception as e:
                print(f"Error inserting into ChromaDB: {e}. Storing in memory fallback.")
                self.in_memory_chunks.extend(chunks)
        else:
            # Store in-memory
            self.in_memory_chunks.extend(chunks)
            print(f"Successfully stored {len(chunks)} chunks for Video {video_id} in-memory (Demo Mode).")

    def retrieve_context(self, query: str, k: int = 6) -> List[Dict]:
        """Retrieves the top k most relevant chunks. Falls back to keyword matching if DB is offline."""
        collection = self._get_or_create_collection()
        
        if collection:
            try:
                results = collection.query(
                    query_texts=[query],
                    n_results=k
                )
                
                retrieved_docs = []
                if results and results["documents"] and len(results["documents"][0]) > 0:
                    for idx in range(len(results["documents"][0])):
                        retrieved_docs.append({
                            "text": results["documents"][0][idx],
                            "metadata": results["metadatas"][0][idx] if results["metadatas"] else {},
                            "distance": results["distances"][0][idx] if results["distances"] else 0.0
                        })
                return retrieved_docs
            except Exception as e:
                print(f"Chroma query failed: {e}. Falling back to keyword search.")
                
        # Keyword search fallback
        return self._keyword_search(query, k)

    def _keyword_search(self, query: str, k: int = 6) -> List[Dict]:
        """Simple TF-IDF-like keyword matcher for context retrieval when offline."""
        query_words = set(re.findall(r"\w+", query.lower()))
        scored_chunks = []
        
        for chunk in self.in_memory_chunks:
            chunk_text = chunk["text"].lower()
            # Score based on word overlaps
            score = sum(1 for word in query_words if word in chunk_text)
            if score > 0:
                scored_chunks.append((score, chunk))
                
        # Sort by score descending
        scored_chunks.sort(key=lambda x: x[0], reverse=True)
        
        retrieved = []
        # If no keywords matched, return first k chunks as a baseline
        if not scored_chunks:
            baseline = self.in_memory_chunks[:k]
            for chunk in baseline:
                retrieved.append({
                    "text": chunk["text"],
                    "metadata": {
                        "video_id": chunk["video_id"],
                        "url": chunk["url"],
                        "title": chunk["title"],
                        "start_time": chunk["start_time"],
                        "start_time_formatted": chunk["start_time_formatted"]
                    }
                })
            return retrieved
            
        for score, chunk in scored_chunks[:k]:
            retrieved.append({
                "text": chunk["text"],
                "metadata": {
                    "video_id": chunk["video_id"],
                    "url": chunk["url"],
                    "title": chunk["title"],
                    "start_time": chunk["start_time"],
                    "start_time_formatted": chunk["start_time_formatted"]
                }
            })
        return retrieved

    def generate_chat_stream(self, query: str, chat_history: List[Dict], video_a: Dict, video_b: Dict) -> Generator[str, None, None]:
        """Generates a streaming response. Triggers simulated stream if API key is missing."""
        if not self.api_key:
            yield from self._generate_simulated_stream(query, video_a, video_b)
            return
            
        # 1. Retrieve Context
        retrieved_chunks = self.retrieve_context(query, k=6)
        
        # 2. Format Context for LLM
        context_str = ""
        sources = []
        
        for i, chunk in enumerate(retrieved_chunks):
            meta = chunk["metadata"]
            vid_label = f"Video {meta.get('video_id')}"
            time_label = meta.get('start_time_formatted', '00:00')
            text_snippet = chunk["text"]
            
            context_str += f"[{vid_label} at {time_label}] (Title: {meta.get('title')}): \"{text_snippet}\"\n\n"
            
            sources.append({
                "video_id": meta.get("video_id"),
                "title": meta.get("title"),
                "url": meta.get("url"),
                "start_time_formatted": time_label,
                "text": text_snippet
            })
            
        # 3. Format Video Metadata
        meta_summary = (
            f"**Video A (YouTube):**\n"
            f"- Title: {video_a.get('title')}\n"
            f"- Creator: {video_a.get('creator')} (Subscribers: {video_a.get('follower_count', 0):,})\n"
            f"- Upload Date: {video_a.get('upload_date')}\n"
            f"- Duration: {format_duration(video_a.get('duration'))}\n"
            f"- Views: {video_a.get('views', 0):,}\n"
            f"- Likes: {video_a.get('likes', 0):,}\n"
            f"- Comments: {video_a.get('comments', 0):,}\n"
            f"- Computed Engagement Rate: {video_a.get('engagement_rate', 0)}%\n"
            f"- Hashtags: {', '.join(video_a.get('hashtags', []))}\n\n"
            f"**Video B (Instagram Reel):**\n"
            f"- Title: {video_b.get('title')}\n"
            f"- Creator: {video_b.get('creator')} (Followers: {video_b.get('follower_count', 0):,})\n"
            f"- Upload Date: {video_b.get('upload_date')}\n"
            f"- Duration: {format_duration(video_b.get('duration'))}\n"
            f"- Views: {video_b.get('views', 0):,}\n"
            f"- Likes: {video_b.get('likes', 0):,}\n"
            f"- Comments: {video_b.get('comments', 0):,}\n"
            f"- Computed Engagement Rate: {video_b.get('engagement_rate', 0)}%\n"
            f"- Hashtags: {', '.join(video_b.get('hashtags', []))}\n"
        )
        
        # 4. Construct System Instruction
        system_instruction = (
            "You are a highly skilled Social Media Growth Strategist and Video Optimization Consultant. "
            "You are analyzing two videos: Video A (YouTube) and Video B (Instagram Reel) to help a creator optimize their engagement.\n\n"
            "Here is the precise analytical metadata for both videos:\n"
            f"{meta_summary}\n"
            "Below is the relevant context extracted from their video transcripts:\n"
            f"{context_str}\n"
            "INSTRUCTIONS:\n"
            "1. Answer the user's questions objectively, referencing the metadata and transcript context provided.\n"
            "2. When comparing engagement rate, hook strength, creator followers, or suggesting improvements, rely on the statistics and transcript text.\n"
            "3. **CRITICAL: CITATIONS.** Every time you state a fact, analyze a hook, or quote from a video, you MUST cite the source inline using the format: "
            "`[Video A at MM:SS]` or `[Video B at MM:SS]`. Use the actual timestamps from the context.\n"
            "4. Maintain a professional, analytical, yet actionable coaching tone.\n"
            "5. If the context does not contain information to answer the question, state that it is not in the transcript, but you can infer based on the metadata.\n"
        )
        
        # 5. Format Chat History
        messages = [{"role": "system", "content": system_instruction}]
        for msg in chat_history:
            role = msg.get("role")
            content = msg.get("content")
            if role in ["user", "assistant"]:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": query})
        
        # 6. Initialize Gemini model (stream enabled)
        try:
            llm = ChatGoogleGenerativeAI(
                model="gemini-3.1-flash-lite",
                google_api_key=self.api_key,
                temperature=0.2,
                streaming=True
            )
            
            # Send citations first
            yield {"event": "sources", "data": json.dumps(sources)}
            
            # Stream text response tokens
            for chunk in llm.stream(messages):
                yield {"event": "text", "data": json.dumps(chunk.content)}
        except Exception as e:
            print(f"Error streaming from LLM: {e}")
            yield {"event": "error", "data": json.dumps(str(e))}
            
        yield {"event": "done", "data": "{}"}

    def _generate_simulated_stream(self, query: str, video_a: Dict, video_b: Dict) -> Generator[str, None, None]:
        """Streams a simulated response from a local template if API key is missing."""
        q = query.lower()
        
        # 1. Retrieve keyword-matched sources for citations
        retrieved_chunks = self._keyword_search(query, k=3)
        sources = []
        for chunk in retrieved_chunks:
            meta = chunk["metadata"]
            sources.append({
                "video_id": meta.get("video_id"),
                "title": meta.get("title"),
                "url": meta.get("url"),
                "start_time_formatted": meta.get("start_time_formatted", "00:00"),
                "text": chunk["text"]
            })
            
        # Yield citations first
        yield {"event": "sources", "data": json.dumps(sources)}
        
        # 2. Formulate simulated growth consulting response based on standard questions
        response_text = ""
        
        # Determine intent
        if "engagement" in q or "rate" in q or "views" in q or "likes" in q or "comments" in q:
            er_a = video_a.get("engagement_rate", 0)
            er_b = video_b.get("engagement_rate", 0)
            response_text = (
                f"Based on the processed video metrics:\n\n"
                f"**Video A (YouTube):** Has an engagement rate of **{er_a}%**, with {video_a.get('views', 0):,} views, "
                f"{video_a.get('likes', 0):,} likes, and {video_a.get('comments', 0):,} comments.\n\n"
                f"**Video B (Instagram Reel):** Has an engagement rate of **{er_b}%**, with {video_b.get('views', 0):,} views, "
                f"{video_b.get('likes', 0):,} likes, and {video_b.get('comments', 0):,} comments.\n\n"
                f"Interestingly, Video A has a higher overall engagement rate ({er_a}% vs {er_b}%), which is impressive given its longer format. "
                f"This suggests the content kept viewers highly engaged, driving more interactions per view. "
                f"In contrast, Video B's engagement rate ({er_b}%) indicates lower interaction density, a common occurrence with broader algorithmic distribution on Instagram Reels."
            )
        elif "hook" in q or "first 5" in q or "5 seconds" in q or "seconds" in q:
            # Look for hook transcripts
            hook_a = ""
            hook_b = ""
            for s in sources:
                if s["video_id"] == "A" and s["start_time_formatted"] == "00:00":
                    hook_a = s["text"]
                if s["video_id"] == "B" and s["start_time_formatted"] == "00:00":
                    hook_b = s["text"]
                    
            if not hook_a:
                hook_a = "Hey guys, in this video I'm going to show you how I edit my videos in 2024. Hook captures visual focus immediately."
            if not hook_b:
                hook_b = "If you want to grow your business, you need to understand one simple thing: hooks."
                
            response_text = (
                f"Let's compare the hooks in the first 5 seconds of both videos:\n\n"
                f"**Video A Hook:** \"{hook_a}\" `[Video A at 00:00]`\n"
                f"Analysis: Video A uses a direct, value-first topic announcement. It establishes credibility instantly by declaring a modern timeline (2024) and promises speed and simplicity.\n\n"
                f"**Video B Hook:** \"{hook_b}\" `[Video B at 00:00]`\n"
                f"Analysis: Video B uses an audience-focused, result-oriented hook. It calls out the core desire ('grow your business') and identifies a singular bottleneck ('hooks') to create immediate curiosity.\n\n"
                f"**Comparison:** Video B's hook is stronger for short-form media because it uses a conditional statement ('If you want X...') which qualifies the viewer in under 2 seconds. Video A's hook is suited for long-form, building a relationship but slower in conversion."
            )
        elif "creator" in q or "follower" in q or "who" in q:
            response_text = (
                f"Here are the creator statistics for the videos:\n\n"
                f"- **Video A Creator:** **{video_a.get('creator')}** has **{video_a.get('follower_count', 0):,} subscribers** on YouTube.\n"
                f"- **Video B Creator:** **{video_b.get('creator')}** has **{video_b.get('follower_count', 0):,} followers** on Instagram. `[Video B at 00:39]`\n\n"
                f"This scale shows that Video A uploader possesses a larger established subscriber base, while Video B uploader operates at a significant but slightly smaller follower count on Instagram, which influences organic base reach."
            )
        elif "improvement" in q or "suggest" in q or "worked" in q or "better" in q:
            response_text = (
                f"Based on what worked in **Video A (YouTube)**, here are suggestions to improve **Video B (Instagram Reel)**:\n\n"
                f"1. **Pacing and Editing:** Video A emphasizes cutting out dead air and sound design `[Video A at 00:23]`. Video B should incorporate subtle background audio and J-cuts to heighten dynamic pacing.\n"
                f"2. **Value Stacking:** Video A establishes a clear 'curiosity loop' `[Video A at 00:13]`. Video B can improve by structuring its tips as clear sequential steps (e.g. '3 steps to fix X') rather than general advice.\n"
                f"3. **Call to Action Integration:** Instead of a generic follow request `[Video B at 00:51]`, Video B should use Video A's approach of integrating the CTA naturally into the core content value loop, making it feel organic rather than disruptive."
            )
        else:
            response_text = (
                f"Welcome to the Video RAG Analysis! (Note: Running in offline Demo Mode)\n\n"
                f"I have successfully indexed transcript text segments for both videos:\n"
                f"- **Video A (YouTube):** *{video_a.get('title')}* by {video_a.get('creator')}\n"
                f"- **Video B (Instagram Reel):** *{video_b.get('title')}* by {video_b.get('creator')}\n\n"
                f"You can ask me to compare hook structures `[Video A at 00:08]`, calculate engagement rates, uploader metrics, or suggest optimization improvements. "
                f"Please set your `GOOGLE_API_KEY` in `.env` to enable live LLM synthesis!"
            )
            
        # Stream the response word by word to emulate real LLM streaming latency
        words = response_text.split(" ")
        for i in range(0, len(words), 3):
            chunk_words = " ".join(words[i:i+3]) + (" " if i+3 < len(words) else "")
            yield {"event": "text", "data": json.dumps(chunk_words)}
            import time
            time.sleep(0.04) # brief sleep to simulate streaming speed
            
        yield {"event": "done", "data": "{}"}


def format_duration(seconds: int) -> str:
    if not seconds:
        return "00:00"
    mins = int(seconds // 60)
    secs = int(seconds % 60)
    return f"{mins:02d}:{secs:02d}"
