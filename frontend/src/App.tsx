import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Video,
  Heart,
  MessageSquare,
  Eye,
  Send,
  Calendar,
  Clock,
  ChevronLeft,
  TrendingUp,
  Users,
  AlertCircle,
  ArrowRight,
  Loader,
  Menu,
  Zap,
  Bot,
  User,
  Sparkles,
  BarChart3,
  GitCompare,
  Lightbulb,
  Hash,
  RotateCcw,
} from "lucide-react";

/* ───────── Interfaces ───────── */
interface VideoMetadata {
  video_id: string;
  url: string;
  title: string;
  description: string;
  creator: string;
  follower_count: number;
  views: number;
  likes: number;
  comments: number;
  engagement_rate: number;
  upload_date: string;
  duration: number;
  hashtags: string[];
}

interface ProcessResponse {
  video_a: VideoMetadata;
  video_b: VideoMetadata;
}

interface SourceCitation {
  video_id: string;
  title: string;
  url: string;
  start_time_formatted: string;
  text: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: SourceCitation[];
}

/* ───────── Markdown Renderer ───────── */
function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  function tryParseTable(startIdx: number): { el: React.ReactNode; consumed: number } | null {
    const tableLines: string[] = [];
    let idx = startIdx;
    while (idx < lines.length && lines[idx].trim().startsWith("|") && lines[idx].trim().endsWith("|")) {
      tableLines.push(lines[idx].trim());
      idx++;
    }
    if (tableLines.length < 2) return null;
    const sepRow = tableLines[1];
    if (!/^\|[\s\-:|]+\|$/.test(sepRow)) return null;

    const parseRow = (row: string) =>
      row.split("|").slice(1, -1).map((c) => c.trim());

    const headers = parseRow(tableLines[0]);
    const dataRows = tableLines.slice(2).map(parseRow);

    const el = (
      <table key={`table-${startIdx}`}>
        <thead>
          <tr>{headers.map((h, hIdx) => <th key={hIdx}>{renderInline(h)}</th>)}</tr>
        </thead>
        <tbody>
          {dataRows.map((row, rIdx) => (
            <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx}>{renderInline(cell)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
    return { el, consumed: tableLines.length };
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") { i++; continue; }

    const tableResult = tryParseTable(i);
    if (tableResult) { elements.push(tableResult.el); i += tableResult.consumed; continue; }

    if (trimmed.startsWith("### ")) { elements.push(<h3 key={i}>{renderInline(trimmed.slice(4))}</h3>); i++; continue; }
    if (trimmed.startsWith("## ")) { elements.push(<h2 key={i}>{renderInline(trimmed.slice(3))}</h2>); i++; continue; }
    if (trimmed.startsWith("# ")) { elements.push(<h1 key={i}>{renderInline(trimmed.slice(2))}</h1>); i++; continue; }
    if (/^[-*_]{3,}$/.test(trimmed)) { elements.push(<hr key={i} />); i++; continue; }

    if (/^[-*]\s/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i].trim())) {
        items.push(<li key={i}>{renderInline(lines[i].trim().slice(2))}</li>);
        i++;
      }
      elements.push(<ul key={`ul-${i}`}>{items}</ul>);
      continue;
    }

    if (/^\d+[.)]\s/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && /^\d+[.)]\s/.test(lines[i].trim())) {
        items.push(<li key={i}>{renderInline(lines[i].trim().replace(/^\d+[.)]\s/, ""))}</li>);
        i++;
      }
      elements.push(<ol key={`ol-${i}`}>{items}</ol>);
      continue;
    }

    elements.push(<p key={i}>{renderInline(trimmed)}</p>);
    i++;
  }

  return elements;
}

function renderInline(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*.*?\*\*|\*.*?\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) parts.push(text.slice(lastIdx, match.index));
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={match.index}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={match.index}>{token.slice(1, -1)}</code>);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) parts.push(text.slice(lastIdx));
  return parts.length === 1 ? parts[0] : <>{parts}</>;
}

/* ───────── Demo Suggestions ───────── */
const DEMO_QUERIES = [
  { icon: <GitCompare style={{width:14,height:14}} />, text: "Compare the opening hooks of both videos — which one grabs attention faster?" },
  { icon: <BarChart3 style={{width:14,height:14}} />, text: "Break down the engagement metrics — which video is performing better and why?" },
  { icon: <Lightbulb style={{width:14,height:14}} />, text: "What 3 actionable improvements would you suggest for the Instagram Reel?" },
  { icon: <Sparkles style={{width:14,height:14}} />, text: "Analyze the content strategy — how does each creator structure their narrative?" },
  { icon: <Users style={{width:14,height:14}} />, text: "Compare the creators' audience size and how it affects reach vs engagement" },
  { icon: <Hash style={{width:14,height:14}} />, text: "Suggest optimal hashtags and posting strategy for maximum discoverability" },
];

/* ───────── App Component ───────── */
export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [videoAUrl, setVideoAUrl] = useState("");
  const [videoBUrl, setVideoBUrl] = useState("");

  const [isProcessing, setIsProcessing] = useState(false);
  const [processStatus, setProcessStatus] = useState("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [videos, setVideos] = useState<ProcessResponse | null>(null);

  const [useManualInput, setUseManualInput] = useState(false);

  const [mTitleA, setMTitleA] = useState("I Built an AI Hacking Team with Hermes Agent (And YOU can too)");
  const [mCreatorA, setMCreatorA] = useState("zSecurity");
  const [mFollowersA, setMFollowersA] = useState(628000);
  const [mViewsA, setMViewsA] = useState(25645);
  const [mLikesA, setMLikesA] = useState(1722);
  const [mCommentsA, setMCommentsA] = useState(79);
  const [mDurationA, setMDurationA] = useState(1751);
  const [mHashtagsA, setMHashtagsA] = useState("HermesAgent, Hacking, AI, Setup, Kanban");
  const [mTranscriptA, setMTranscriptA] = useState(
    "Welcome to zSecurity! In today's video, I'll show you how to build a 24/7 AI hacking team on the cloud using Hermes Agent. Hermes Agent is a self-improving AI agent designed to execute complex, multi-step technical workflows on its own. We will set it up with control via Telegram so you can launch tasks from your phone. We will also enable God Mode skill to bypass LLM censorship using jailbreak techniques. For handoff and parallel execution, we will configure the Kanban board. We'll use all of this to find the location of a target autonomously without doing anything ourselves."
  );

  const [mTitleB, setMTitleB] = useState("Video by rourke");
  const [mCreatorB, setMCreatorB] = useState("Rourke Sefton-Minns");
  const [mFollowersB, setMFollowersB] = useState(385000);
  const [mViewsB, setMViewsB] = useState(100000);
  const [mLikesB, setMLikesB] = useState(221346);
  const [mCommentsB, setMCommentsB] = useState(15210);
  const [mDurationB, setMDurationB] = useState(43);
  const [mHashtagsB, setMHashtagsB] = useState("AIMasterList, AIVideoCreation, AIImageCreation, AICharacterCreation, AIEcommerce");
  const [mTranscriptB, setMTranscriptB] = useState(
    "If you want to make AI images, use Midjourney. If you want to go from image to video, use Kling AI. If you want to create this AI match effect, use LTX Studio. If you want to change the lighting in your images, use Magnific AI. If you want to create AI characters with your own motion, use Viggle. If you want to lip sync onto other characters, then you can use Hedra. If you want models to hold your products, use Flair AI. If you want to create AI product imagery, use Piccopilot. If you want to create videos of models wearing clothes, then you can use Rendernet. If you just want to put clothes on models, then you can use HowToWear AI. If you want to replace things in your videos, use Pika. If you want AI visual effects of your products, use OpenMagic. If you want a library of free AI tools, then you can use Hugging Face. And lastly, if you want commercially safe AI content, then use Adobe Firefly."
  );

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamedText, setStreamedText] = useState("");
  const [streamedSources, setStreamedSources] = useState<SourceCitation[]>([]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamedText]);

  useEffect(() => {
    const fetchCached = async () => {
      try {
        const response = await fetch("http://localhost:8000/api/videos");
        if (response.ok) {
          const data = await response.json();
          if (data.video_a && data.video_b) {
            setVideos(data);
            setProcessStatus("complete");
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `✅ **Session Restored!** I've loaded your previously analyzed videos:\n\n| | YouTube (Video A) | Instagram Reel (Video B) |\n|---|---|---|\n| **Title** | ${data.video_a.title} | ${data.video_b.title} |\n| **Creator** | ${data.video_a.creator} | ${data.video_b.creator} |\n| **Engagement** | ${data.video_a.engagement_rate}% | ${data.video_b.engagement_rate}% |\n\nI'm ready to analyze! Try asking me to compare hooks, break down engagement, or suggest improvements.`,
              },
            ]);
          }
        }
      } catch {
        console.log("No previous session cache found.");
      }
    };
    fetchCached();
  }, []);

  /* ─── Process Videos ─── */
  const handleProcessVideos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoAUrl || !videoBUrl) {
      setErrorMsg("Please provide both a YouTube URL and an Instagram Reels URL.");
      return;
    }

    setIsProcessing(true);
    setProcessStatus("processing");
    setErrorMsg("");
    setVideos(null);

    const payload: any = { video_a_url: videoAUrl, video_b_url: videoBUrl };

    if (useManualInput) {
      payload.manual_a = {
        title: mTitleA, creator: mCreatorA, follower_count: Number(mFollowersA),
        views: Number(mViewsA), likes: Number(mLikesA), comments: Number(mCommentsA),
        duration: Number(mDurationA),
        hashtags: mHashtagsA.split(",").map((t) => t.trim()).filter(Boolean),
        transcript: mTranscriptA,
      };
      payload.manual_b = {
        title: mTitleB, creator: mCreatorB, follower_count: Number(mFollowersB),
        views: Number(mViewsB), likes: Number(mLikesB), comments: Number(mCommentsB),
        duration: Number(mDurationB),
        hashtags: mHashtagsB.split(",").map((t) => t.trim()).filter(Boolean),
        transcript: mTranscriptB,
      };
    }

    try {
      const response = await fetch("http://localhost:8000/api/process-videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.detail || "Failed to process videos.");
      }
      const data = (await response.json()) as ProcessResponse;
      setVideos(data);
      setProcessStatus("complete");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `🎉 **Videos Analyzed Successfully!**\n\nI've extracted transcripts, computed engagement metrics, and indexed everything into the vector database. Here's a quick summary:\n\n| Metric | Video A (YouTube) | Video B (Instagram Reel) |\n|---|---|---|\n| **Title** | ${data.video_a.title} | ${data.video_b.title} |\n| **Creator** | ${data.video_a.creator} | ${data.video_b.creator} |\n| **Views** | ${data.video_a.views.toLocaleString()} | ${data.video_b.views.toLocaleString()} |\n| **Likes** | ${data.video_a.likes.toLocaleString()} | ${data.video_b.likes.toLocaleString()} |\n| **Comments** | ${data.video_a.comments.toLocaleString()} | ${data.video_b.comments.toLocaleString()} |\n| **Engagement Rate** | ${data.video_a.engagement_rate}% | ${data.video_b.engagement_rate}% |\n| **Duration** | ${Math.floor(data.video_a.duration / 60)}m ${data.video_a.duration % 60}s | ${data.video_b.duration}s |\n\n### 🚀 What would you like to explore?\n\nI can compare **hooks**, analyze **pacing and structure**, benchmark **engagement**, or suggest **optimizations**. Just ask!`,
        },
      ]);
    } catch (err: any) {
      setProcessStatus("error");
      setErrorMsg(err.message || "An unexpected error occurred.");
    } finally {
      setIsProcessing(false);
    }
  };

  /* ─── Send Chat Query ─── */
  const handleSendQuery = useCallback(
    async (queryOverride?: string) => {
      const query = (queryOverride || chatInput).trim();
      if (!query || isStreaming || processStatus !== "complete") return;

      const userMessage: ChatMessage = { role: "user", content: query };
      const updatedMessages = [...messages, userMessage];
      setMessages(updatedMessages);
      setChatInput("");
      setIsStreaming(true);
      setStreamedText("");
      setStreamedSources([]);

      const history = updatedMessages.slice(1).map((msg) => ({
        role: msg.role,
        content: msg.content,
      }));

      try {
        const response = await fetch("http://localhost:8000/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, chat_history: history.slice(0, -1) }),
        });
        if (!response.ok) throw new Error("Failed to communicate with chat server.");

        const reader = response.body?.getReader();
        const decoder = new TextDecoder("utf-8");
        if (!reader) throw new Error("No readable stream available.");

        let buffer = "";
        let tempSources: SourceCitation[] = [];
        let tempText = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          let currentEvent = "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            if (trimmed.startsWith("event: ")) {
              currentEvent = trimmed.slice(7).trim();
            } else if (trimmed.startsWith("data: ")) {
              const dataStr = trimmed.slice(6).trim();
              if (currentEvent === "sources") {
                tempSources = JSON.parse(dataStr);
                setStreamedSources(tempSources);
              } else if (currentEvent === "text") {
                const textChunk = JSON.parse(dataStr);
                tempText += textChunk;
                setStreamedText(tempText);
              } else if (currentEvent === "error") {
                const errMsg = JSON.parse(dataStr);
                tempText += `\n*[Error: ${errMsg}]*`;
                setStreamedText(tempText);
              }
            }
          }
        }

        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: tempText, sources: tempSources },
        ]);
        setStreamedText("");
        setStreamedSources([]);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `❌ Failed to fetch response: ${err.message || "Server Error."}` },
        ]);
      } finally {
        setIsStreaming(false);
      }
    },
    [chatInput, isStreaming, processStatus, messages]
  );

  const handleResetSession = async () => {
    try {
      const response = await fetch("http://localhost:8000/api/reset", {
        method: "POST",
      });
      if (response.ok) {
        setVideos(null);
        setProcessStatus("idle");
        setMessages([]);
        setVideoAUrl("");
        setVideoBUrl("");
        setErrorMsg("");
      } else {
        console.error("Failed to reset session.");
      }
    } catch (err) {
      console.error("Error resetting session:", err);
    }
  };

  /* ─── Helpers ─── */
  const getYoutubeId = (url: string) => {
    const match = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    return match && match[2].length === 11 ? match[2] : null;
  };

  const getInstagramShortcode = (url: string) => {
    const parts = url.replace(/\/$/, "").split("/");
    const idx = parts.indexOf("reel") !== -1 ? parts.indexOf("reel") : parts.indexOf("p");
    if (idx !== -1 && idx + 1 < parts.length) return parts[idx + 1];
    return parts[parts.length - 1];
  };

  const youtubeId = videos ? getYoutubeId(videos.video_a.url) : null;
  const instagramShortcode = videos ? getInstagramShortcode(videos.video_b.url) : null;
  const fmtNum = (n: number) => n.toLocaleString();
  const fmtDuration = (s: number) => `${Math.floor(s / 60)}m ${s % 60}s`;

  const showWelcome = messages.length === 0 && processStatus !== "complete";
  const showSuggestions = processStatus === "complete" && messages.length <= 3 && !isStreaming;

  /* ───────── Render ───────── */
  return (
    <div className="app-layout">
      {/* ─── Sidebar ─── */}
      <aside className={`sidebar ${sidebarOpen ? "" : "collapsed"}`}>
        <div className="sidebar-header">
          <div className="brand">
            <div className="brand-logo"><Zap /></div>
            <div>
              <h1>VideoRAG</h1>
              <span className="brand-version">AI-Powered Analysis</span>
            </div>
          </div>
          <button className="sidebar-toggle-btn" onClick={() => setSidebarOpen(false)} title="Collapse sidebar">
            <ChevronLeft />
          </button>
        </div>

        <div className="sidebar-content">
          <div className="form-section">
            <h2>Process Videos</h2>
            <form onSubmit={handleProcessVideos}>
              <div className="input-row">
                <label htmlFor="yt-url"><Video style={{width:14,height:14}} /> YouTube URL</label>
                <input id="yt-url" type="url" placeholder="https://www.youtube.com/watch?v=..." value={videoAUrl} onChange={(e) => setVideoAUrl(e.target.value)} disabled={isProcessing} />
              </div>
              <div className="input-row">
                <label htmlFor="ig-url"><Video style={{width:14,height:14}} /> Instagram Reel URL</label>
                <input id="ig-url" type="url" placeholder="https://www.instagram.com/reel/..." value={videoBUrl} onChange={(e) => setVideoBUrl(e.target.value)} disabled={isProcessing} />
              </div>

              <div className="toggle-row" onClick={() => setUseManualInput(!useManualInput)}>
                <input id="toggle-manual" type="checkbox" checked={useManualInput} onChange={(e) => setUseManualInput(e.target.checked)} onClick={(e) => e.stopPropagation()} />
                <label htmlFor="toggle-manual">⚡ Manual Ingestion Mode (skip scraping)</label>
              </div>

              {useManualInput && (
                <>
                  <div className="manual-fields">
                    <h4 className="yt-label">Video A — YouTube</h4>
                    <input type="text" placeholder="Title" value={mTitleA} onChange={(e) => setMTitleA(e.target.value)} />
                    <input type="text" placeholder="Creator" value={mCreatorA} onChange={(e) => setMCreatorA(e.target.value)} />
                    <div className="grid-2">
                      <input type="number" placeholder="Followers" value={mFollowersA} onChange={(e) => setMFollowersA(Number(e.target.value))} />
                      <input type="number" placeholder="Views" value={mViewsA} onChange={(e) => setMViewsA(Number(e.target.value))} />
                    </div>
                    <div className="grid-3">
                      <input type="number" placeholder="Likes" value={mLikesA} onChange={(e) => setMLikesA(Number(e.target.value))} />
                      <input type="number" placeholder="Comments" value={mCommentsA} onChange={(e) => setMCommentsA(Number(e.target.value))} />
                      <input type="number" placeholder="Duration (s)" value={mDurationA} onChange={(e) => setMDurationA(Number(e.target.value))} />
                    </div>
                    <input type="text" placeholder="Hashtags (comma separated)" value={mHashtagsA} onChange={(e) => setMHashtagsA(e.target.value)} />
                    <textarea placeholder="Transcript text" value={mTranscriptA} onChange={(e) => setMTranscriptA(e.target.value)} rows={3} />
                  </div>
                  <div className="manual-fields">
                    <h4 className="ig-label">Video B — Instagram Reel</h4>
                    <input type="text" placeholder="Title" value={mTitleB} onChange={(e) => setMTitleB(e.target.value)} />
                    <input type="text" placeholder="Creator" value={mCreatorB} onChange={(e) => setMCreatorB(e.target.value)} />
                    <div className="grid-2">
                      <input type="number" placeholder="Followers" value={mFollowersB} onChange={(e) => setMFollowersB(Number(e.target.value))} />
                      <input type="number" placeholder="Views" value={mViewsB} onChange={(e) => setMViewsB(Number(e.target.value))} />
                    </div>
                    <div className="grid-3">
                      <input type="number" placeholder="Likes" value={mLikesB} onChange={(e) => setMLikesB(Number(e.target.value))} />
                      <input type="number" placeholder="Comments" value={mCommentsB} onChange={(e) => setMCommentsB(Number(e.target.value))} />
                      <input type="number" placeholder="Duration (s)" value={mDurationB} onChange={(e) => setMDurationB(Number(e.target.value))} />
                    </div>
                    <input type="text" placeholder="Hashtags (comma separated)" value={mHashtagsB} onChange={(e) => setMHashtagsB(e.target.value)} />
                    <textarea placeholder="Transcript text" value={mTranscriptB} onChange={(e) => setMTranscriptB(e.target.value)} rows={3} />
                  </div>
                </>
              )}

              {errorMsg && (
                <div className="error-banner"><AlertCircle /><p>{errorMsg}</p></div>
              )}

              <button type="submit" className="btn-analyze" disabled={isProcessing}>
                {isProcessing ? (
                  <><Loader className="spinner-icon" /><span>Analyzing transcripts & computing metrics…</span></>
                ) : (
                  <><span>Analyze Videos</span><ArrowRight /></>
                )}
              </button>
            </form>

            {isProcessing && (
              <div className="processing-steps">
                <div className="step-item active"><Loader style={{width:14,height:14}} /> Downloading audio & extracting transcripts…</div>
                <div className="step-item"><Zap style={{width:14,height:14}} /> Computing engagement metrics</div>
                <div className="step-item"><BarChart3 style={{width:14,height:14}} /> Indexing chunks into ChromaDB vector store</div>
              </div>
            )}
          </div>

          {/* Video Cards */}
          {videos && (
            <div className="video-cards-section">
              <h2>Analyzed Videos</h2>

              {/* YouTube Card */}
              <div className="video-card">
                <div className="video-embed">
                  {youtubeId ? (
                    <iframe src={`https://www.youtube.com/embed/${youtubeId}`} title="YouTube video player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
                  ) : (
                    <div className="video-embed-fallback">YouTube Player Unavailable</div>
                  )}
                </div>
                <div className="video-meta">
                  <span className="video-badge badge-yt"><Video style={{ width: 12, height: 12 }} /> YouTube</span>
                  <h3>{videos.video_a.title}</h3>
                  <div className="engagement-highlight">
                    <TrendingUp />
                    <div>
                      <span className="er-label">Engagement Rate</span>
                      <span className="er-value">{videos.video_a.engagement_rate}%</span>
                    </div>
                  </div>
                  <div className="stats-grid">
                    <div className="stat-item"><Users /><div><span className="stat-label">Creator</span><span className="stat-value">{videos.video_a.creator}</span><span className="stat-sub">{fmtNum(videos.video_a.follower_count)} subs</span></div></div>
                    <div className="stat-item"><Eye /><div><span className="stat-label">Views</span><span className="stat-value">{fmtNum(videos.video_a.views)}</span></div></div>
                    <div className="stat-item"><Heart /><div><span className="stat-label">Likes</span><span className="stat-value">{fmtNum(videos.video_a.likes)}</span></div></div>
                    <div className="stat-item"><MessageSquare /><div><span className="stat-label">Comments</span><span className="stat-value">{fmtNum(videos.video_a.comments)}</span></div></div>
                  </div>
                  <div className="meta-pills">
                    <span className="pill"><Calendar /> {videos.video_a.upload_date}</span>
                    <span className="pill"><Clock /> {fmtDuration(videos.video_a.duration)}</span>
                  </div>
                  {videos.video_a.hashtags.length > 0 && (
                    <div className="hashtags">{videos.video_a.hashtags.map((tag, i) => <span key={i} className="hashtag-chip">#{tag}</span>)}</div>
                  )}
                </div>
              </div>

              {/* Instagram Card */}
              <div className="video-card">
                <div className="video-embed">
                  {instagramShortcode ? (
                    <iframe src={`https://www.instagram.com/p/${instagramShortcode}/embed/`} title="Instagram Reel player" scrolling="no" />
                  ) : (
                    <div className="video-embed-fallback">Instagram Player Unavailable</div>
                  )}
                </div>
                <div className="video-meta">
                  <span className="video-badge badge-ig"><Video style={{ width: 12, height: 12 }} /> Instagram Reel</span>
                  <h3>{videos.video_b.title}</h3>
                  <div className="engagement-highlight">
                    <TrendingUp />
                    <div>
                      <span className="er-label">Engagement Rate</span>
                      <span className="er-value">{videos.video_b.engagement_rate}%</span>
                    </div>
                  </div>
                  <div className="stats-grid">
                    <div className="stat-item"><Users /><div><span className="stat-label">Creator</span><span className="stat-value">{videos.video_b.creator}</span><span className="stat-sub">{fmtNum(videos.video_b.follower_count)} followers</span></div></div>
                    <div className="stat-item"><Eye /><div><span className="stat-label">Views</span><span className="stat-value">{fmtNum(videos.video_b.views)}</span></div></div>
                    <div className="stat-item"><Heart /><div><span className="stat-label">Likes</span><span className="stat-value">{fmtNum(videos.video_b.likes)}</span></div></div>
                    <div className="stat-item"><MessageSquare /><div><span className="stat-label">Comments</span><span className="stat-value">{fmtNum(videos.video_b.comments)}</span></div></div>
                  </div>
                  <div className="meta-pills">
                    <span className="pill"><Calendar /> {videos.video_b.upload_date}</span>
                    <span className="pill"><Clock /> {videos.video_b.duration}s</span>
                  </div>
                  {videos.video_b.hashtags.length > 0 && (
                    <div className="hashtags">{videos.video_b.hashtags.map((tag, i) => <span key={i} className="hashtag-chip">#{tag}</span>)}</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* ─── Chat Panel ─── */}
      <section className="chat-panel">
        <div className="chat-topbar">
          {!sidebarOpen && (
            <button className="topbar-menu-btn" onClick={() => setSidebarOpen(true)} title="Open sidebar">
              <Menu />
            </button>
          )}
          <div className="chat-topbar-info">
            <h2>VideoRAG Assistant</h2>
            <p>
              {processStatus === "complete"
                ? `Analyzing: ${videos?.video_a.title || "Video A"} vs ${videos?.video_b.title || "Video B"}`
                : "Enter video URLs in the sidebar → click Analyze Videos to begin"}
            </p>
          </div>
          <div className={`status-indicator ${processStatus === "complete" ? "online" : "offline"}`}>
            <div className={`status-dot ${processStatus === "complete" ? "online" : "offline"}`} />
            {processStatus === "complete" ? "Ready" : "Waiting"}
          </div>
          {processStatus === "complete" && (
            <button className="btn-reset-session" onClick={handleResetSession} title="Reset Session">
              <RotateCcw style={{ width: 14, height: 14 }} />
              <span>Reset Session</span>
            </button>
          )}
        </div>

        {/* Messages */}
        <div className="chat-messages">
          {/* Welcome Hero when no messages */}
          {showWelcome && (
            <div className="welcome-hero">
              <div className="welcome-icon-ring"><Zap /></div>
              <h2>Welcome to VideoRAG</h2>
              <p>Your AI-powered video analysis assistant. Compare YouTube and Instagram content side-by-side with RAG-enhanced insights.</p>
              <p style={{fontSize: '0.82rem', color: 'var(--text-muted)'}}>Enter your video URLs in the sidebar to get started →</p>
              <div className="welcome-features">
                <div className="welcome-feature">
                  <GitCompare />
                  <div><strong>Hook Analysis</strong><span>Compare opening hooks & attention-grabbing strategies</span></div>
                </div>
                <div className="welcome-feature">
                  <BarChart3 />
                  <div><strong>Engagement Metrics</strong><span>Deep dive into views, likes, comments & ER%</span></div>
                </div>
                <div className="welcome-feature">
                  <Lightbulb />
                  <div><strong>Smart Suggestions</strong><span>Get actionable tips to optimize your content</span></div>
                </div>
                <div className="welcome-feature">
                  <Sparkles />
                  <div><strong>RAG Citations</strong><span>Every insight backed by exact transcript timestamps</span></div>
                </div>
              </div>
            </div>
          )}

          {messages.map((msg, idx) => (
            <div key={idx} className={`msg-row ${msg.role}`}>
              <div className="msg-avatar">
                {msg.role === "assistant" ? <Bot /> : <User />}
              </div>
              <div className="msg-bubble">
                {msg.role === "assistant" ? (
                  <>{renderMarkdown(msg.content)}</>
                ) : (
                  <p>{msg.content}</p>
                )}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="sources-block">
                    <p className="src-title">📎 Cited Sources ({msg.sources.length})</p>
                    <div className="src-list">
                      {msg.sources.map((src, sIdx) => (
                        <div key={sIdx} className="src-chip">
                          <span className={`src-badge ${src.video_id === "A" ? "yt" : "ig"}`}>
                            Video {src.video_id} @ {src.start_time_formatted}
                          </span>
                          <p className="src-excerpt">"{src.text}"</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Streaming bubble */}
          {isStreaming && streamedText && (
            <div className="msg-row assistant">
              <div className="msg-avatar"><Bot /></div>
              <div className="msg-bubble">
                {renderMarkdown(streamedText)}
                <span className="stream-cursor" />
                {streamedSources.length > 0 && (
                  <div className="sources-block">
                    <p className="src-title">📎 Cited Sources ({streamedSources.length})</p>
                    <div className="src-list">
                      {streamedSources.map((src, sIdx) => (
                        <div key={sIdx} className="src-chip">
                          <span className={`src-badge ${src.video_id === "A" ? "yt" : "ig"}`}>
                            Video {src.video_id} @ {src.start_time_formatted}
                          </span>
                          <p className="src-excerpt">"{src.text}"</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Thinking Indicator */}
          {isStreaming && !streamedText && (
            <div className="msg-row assistant">
              <div className="msg-avatar"><Bot /></div>
              <div className="msg-bubble">
                <div className="thinking-indicator">
                  <div className="thinking-dots">
                    <span /><span /><span />
                  </div>
                  <span className="thinking-text">Retrieving context & generating response…</span>
                </div>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Demo Suggestion Chips */}
        {showSuggestions && (
          <div className="demo-suggestions">
            <span className="demo-suggestions-label">💡 Suggested Questions</span>
            {DEMO_QUERIES.map((q, i) => (
              <button key={i} className="suggestion-chip" onClick={() => handleSendQuery(q.text)} disabled={isStreaming}>
                {q.icon} {q.text}
              </button>
            ))}
          </div>
        )}

        {/* Input */}
        <div className="chat-input-area">
          <form className="chat-input-wrapper" onSubmit={(e) => { e.preventDefault(); handleSendQuery(); }}>
            <input
              type="text"
              placeholder={processStatus === "complete" ? "Ask about hooks, engagement, content strategy, improvements…" : "Analyze videos first to start chatting…"}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={processStatus !== "complete" || isStreaming}
            />
            <button type="submit" className="btn-send" disabled={processStatus !== "complete" || isStreaming || !chatInput.trim()}>
              <Send />
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
