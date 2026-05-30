# 🎬 VideoRAG: Dynamic Video RAG Chatbot

VideoRAG is a high-performance, full-stack video Retrieval-Augmented Generation (RAG) chatbot designed to help creators, marketers, and growth strategists analyze and optimize YouTube videos and Instagram Reels side-by-side. 

---

## 🏗️ Architecture & Frameworks (At Every Level)

VideoRAG is built with a decoupled, modern web architecture separating the interactive frontend, API backend, vector search engine, and LLM orchestration layers:

### 1. Frontend (Client Layer)
* **Framework**: **React 18** bootstrapped with **Vite** and **TypeScript** for a type-safe, ultra-fast development and build pipeline.
* **Styling**: Pure **Vanilla CSS** leveraging custom CSS variables (Design Tokens) to create a premium, responsive glassmorphism theme, smooth animations, and a collapsible sidebar layout.
* **Icons**: **Lucide React** for modern, lightweight vector iconography.
* **Streaming Consumer**: Native Javascript `TextDecoder` and `ReadableStream` interfaces consuming Server-Sent Events (SSE) to render live, streamed responses chunk-by-chunk.

### 2. Backend (API Layer)
* **Framework**: **FastAPI** (Python 3.13) to handle high-concurrency asynchronous API requests.
* **Web Server**: **Uvicorn** running as the ASGI server.
* **Data Validation**: **Pydantic v2** models to strictly validate incoming payloads (`ProcessRequest`, `ChatRequest`, `ManualMetadata`).
* **Streaming Protocol**: **SSE (Server-Sent Events)** powered by `sse-starlette` to stream LLM responses and sources in real-time.

### 3. Vector Database & Storage (Retrieval Layer)
* **Vector Database**: **ChromaDB** running as a local persistent client. It handles indexing, document storage, and vector searches.
* **Embeddings**: **Google Generative AI Embeddings** (`models/gemini-embedding-001`) via LangChain to convert raw transcript text segments into 768-dimensional vector representations.

### 4. Orchestration & LLM (AI Inference Layer)
* **LLM Engine**: **ChatGoogleGenerativeAI** utilizing `gemini-3.1-flash-lite` (or fallback templates in offline mode). This model balances rapid inference, reasoning, and cost-effective performance.
* **Orchestration**: **LangChain** framework handles combining system instructions, prompt formulation, conversational chat history injection, and retrieval context parsing into a unified streaming output.

---

## 🔄 How It Works (Step-by-Step Flow)

```mermaid
graph TD
    A[Input URLs] --> B[Scraper / Ingestion Pipeline]
    B --> C[Compute Metadata & Engagement]
    C --> D[ChromaDB Ingestion & Embedding]
    C --> E[Local JSON Cache]
    D --> F[Semantic Search Engine]
    G[User Query] --> F
    F --> H[LangChain Prompt Assembly]
    E --> H
    H --> I[Gemini 1.5/3.1 Inference]
    I --> J[Server-Sent Events Stream]
    J --> K[React UI Client Rendering]
```

1. **URL Ingestion**: The user inputs a YouTube URL and an Instagram Reel URL in the sidebar.
2. **Metadata & Transcript Extraction**:
   * The backend processes the URLs, calling scraper utilities (`yt-dlp` for YouTube, scraping simulation or manual entries for Reels).
   * Key metadata is collected: Views, Likes, Comments, Followers, Upload Date, and Duration.
3. **Engagement Calculation**: The backend calculates the Engagement Rate (ER%) mathematically:
   $$\text{Engagement Rate} = \frac{\text{Likes} + \text{Comments}}{\text{Views}} \times 100$$
4. **Transcript Chunking & Vector Embedding**:
   * Long transcripts are split into logical paragraphs/sentences matching specific video timestamps.
   * Chunks are sent to the Google Gemini Embeddings API and converted into dense numerical vectors.
   * Vectors are inserted into ChromaDB with metadata tags (`video_id`, `start_time`, `text`, `url`).
5. **Contextual Chat Query**:
   * When a user asks a question, the query is embedded using the same Gemini Embeddings model.
   * ChromaDB performs a **Cosine Similarity** semantic search to retrieve the 6 most relevant text excerpts across both transcripts.
6. **Prompt Synthesis & Streaming**:
   * The system combines the retrieved transcript context, the raw video metadata, and the conversation history into a structured system prompt.
   * The prompt is sent to Gemini, which streams the response back to the frontend.
   * Chunks are parsed in real-time in the browser, showing markdown formatting, inline citation badges, and clickable sources.

---

## 💾 Where the Data is Stored

All user data and indexing are stored locally within the workspace directory:

1. **Persistent Metadata Cache**: 
   * **Path**: `backend/video_cache.json`
   * **Purpose**: Saves the metadata (title, creator, views, likes, comments, engagement rate) for the active session. This allows instant UI recovery when reloading or opening the app, bypassing the need to scrape or run ingestions twice.
2. **Vector Index & Text Chunks**:
   * **Path**: `backend/chroma_db/`
   * **Purpose**: A persistent local database directory containing SQLite files and parquet embeddings. ChromaDB stores the vectors and the original text segments here.
3. **Environment Keys**:
   * **Path**: `backend/.env`
   * **Purpose**: Securely stores the `GOOGLE_API_KEY` used for embedding generation and live chat completions.

---

## 🧠 Why VideoRAG is so Good at Analyzing

VideoRAG outperforms general-purpose chatbots by using an architecture tailored to video analytics and marketing growth:

* **Dual-Context Cross-Referencing**: Instead of analyzing videos in isolation, VideoRAG puts both YouTube (long-form) and Instagram Reel (short-form) data into the LLM context simultaneously. This enables direct, cross-platform comparative analysis.
* **Grounded Citations**: The LLM is strictly constrained by system instructions to reference facts using exact timestamp brackets (e.g., `[Video A at 02:14]`). Every claim or hook analysis is backed by actual transcript data, preventing hallucinations.
* **Hybrid Analysis (Quantitative + Qualitative)**:
  * **Quantitative**: We pre-calculate metrics (like ER%) mathematically on the backend. This prevents LLMs from making arithmetic mistakes.
  * **Qualitative**: ChromaDB retrieves semantic meaning from transcripts, letting the model compare spoken words, pitch hooks, calls-to-action, and narrative structure.
* **Scraper Resiliency**: If scraping is rate-limited or blocked, the backend automatically fails-safe to cached records or manual ingest overrides. The pipeline is designed for uninterrupted demos and presentations.

---

## 🚀 Cost & Scalability Analysis (1,000+ Creators/Day)

During a live interview, a "top 1% engineer" must be ready to defend their architectural choices and costing. Here is the rationale behind our design and how it scales:

### 1. The Scraping Challenge & Cost Trade-offs
Instagram employs strict anti-bot mitigations (TLS fingerprinting, IP rate limits, and login walls).
- **Direct Scraping (Puppeteer, Playwright, curl-cffi, Residential Proxies):**
  - *Cost:* Operating a pool of residential proxies to process 1,000 requests/day costs roughly **$50–$100/month**.
  - *Reliability:* Scrapers break frequently when DOM selectors change (high maintenance). Failure rate is typically 15-25%.
- **Managed Scraping APIs (e.g., Apify Instagram Reels Scraper):**
  - *Cost:* Managed scraping endpoints charge per success (typically **$0.005 per Reel**). For 1,000 Reels/day, the cost is $5/day, or **~$150/month**.
  - *Reliability:* 100% success rate, proxy rotation and bypass logic are managed by the provider, resulting in **zero developer maintenance costs**.
  - *Recommendation:* **Managed Scraping APIs are the lowest-cost, highest-quality path to scale.**

### 2. The Vector Database & Ingestion
- **ChromaDB (Local Persistent):**
  - *Cost:* **$0** (runs in-process, storage matches disk cost).
  - *Scalability:* ChromaDB stores vectors on-disk. For 1,000 creators a day processing 2 videos each (~2,000 videos/day), assuming an average transcript has 30 chunks, we generate 60,000 chunks/day.
  - *Disk Footprint:* 60,000 chunks × 1.5KB = **~90MB of storage/day**. In 30 days, this is under 3GB. A simple VPS can run this indefinitely for $5–$10/month.
  - *Scaling Limit:* Once the active dataset exceeds 5 million vectors, we would transition to a serverless distributed database like **Qdrant** or **Pinecone** to decouple compute and storage.

### 3. LLM & Embeddings (Gemini API)
- **Gemini API (Free Tier / Pay-as-you-go):**
  - *Free Tier:* 15 RPM (Requests Per Minute) is sufficient for initial testing and small teams.
  - *Pay-as-you-go:* Gemini 1.5/3.1 Flash is extremely inexpensive ($0.075 / 1M input tokens, $0.30 / 1M output tokens).
  - *Cost at Scale:* 1,000 creators doing 5 chat turns each = 5,000 queries/day. 
    - Input tokens per query (system prompt + 6 context chunks + history) = ~4,000 tokens.
    - Output tokens per query = ~300 tokens.
    - Daily Cost: (5,000 × 4,000 × $0.075/1M) + (5,000 × 300 × $0.30/1M) = **$1.50 + $0.45 = $1.95/day (~$60/month)**.

---

## ⚙️ Setup & Installation

### Backend Setup
1. Navigate to the backend folder:
   ```bash
   cd backend
   ```
2. Create a virtual environment and activate it:
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   ```
3. Install dependencies:
   ```bash
   pip install --upgrade pip
   pip install -r requirements.txt
   ```
4. Set up your API key in a `.env` file:
   ```bash
   GOOGLE_API_KEY="your_api_key_here"
   ```
5. Start the FastAPI server:
   ```bash
   python3 main.py
   ```
   The backend will run on `http://localhost:8000`.

### Frontend Setup
1. Navigate to the frontend folder:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the React dev server:
   ```bash
   npm run dev
   ```
   The application will open on `http://localhost:5173`.
