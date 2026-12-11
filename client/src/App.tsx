import { DragEvent, FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthUser,
  ChatMessage,
  ChatSummary,
  DocumentSummary,
  askQuestion,
  createChat,
  deleteChat,
  deleteDocument,
  getMe,
  listChatMessages,
  listChats,
  listDocuments,
  login,
  logout,
  register,
  renameChat,
  uploadDocument,
  uploadNewVersion,
} from './api';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fileExtensionBadge(fileName: string): { label: string; tone: string } {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return { label: 'PDF', tone: 'bg-rose-50 text-rose-700 border-rose-200/80' };
  if (ext === 'md') return { label: 'MD', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' };
  return { label: 'TXT', tone: 'bg-slate-100 text-slate-700 border-slate-200' };
}

function ShieldCheckIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M9.661 2.237a.531.531 0 0 1 .678 0 11.947 11.947 0 0 0 7.078 2.749.5.5 0 0 1 .479.425c.069.52.104 1.05.104 1.59 0 5.162-3.26 9.563-7.834 11.256a.48.48 0 0 1-.332 0C5.26 16.564 2 12.163 2 7c0-.538.035-1.069.104-1.589a.5.5 0 0 1 .48-.425 11.947 11.947 0 0 0 7.077-2.75Zm4.196 5.954a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function PlusIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z" />
    </svg>
  );
}

function UploadIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path d="M9.25 13.25a.75.75 0 0 0 1.5 0V4.636l2.955 3.129a.75.75 0 0 0 1.09-1.03l-4.25-4.5a.75.75 0 0 0-1.09 0l-4.25 4.5a.75.75 0 1 0 1.09 1.03L9.25 4.636v8.614Z" />
      <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
    </svg>
  );
}

function SendIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3.105 2.288a.75.75 0 0 0-.826.95l1.414 4.926A1.5 1.5 0 0 0 5.135 9.25h6.115a.75.75 0 0 1 0 1.5H5.135a1.5 1.5 0 0 0-1.442 1.086l-1.414 4.926a.75.75 0 0 0 .826.95 28.897 28.897 0 0 0 15.293-7.155.75.75 0 0 0 0-1.114A28.897 28.897 0 0 0 3.105 2.288Z" />
    </svg>
  );
}

function Spinner({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-85" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V1C5.925 1 1 5.925 1 12h3Z" />
    </svg>
  );
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatsLoadError, setChatsLoadError] = useState<string | null>(null);
  const [creatingChat, setCreatingChat] = useState(false);
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChatData, setLoadingChatData] = useState(false);
  const [docSearch, setDocSearch] = useState('');
  const [docError, setDocError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);

  const [mobilePanel, setMobilePanel] = useState<'chats' | 'chat' | 'docs'>('chat');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    getMe()
      .then((me) => setUser(me))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setChats([]);
      setActiveChatId(null);
      setDocuments([]);
      setMessages([]);
      return;
    }

    void initializeChats();
  }, [user]);

  useEffect(() => {
    if (!user || !activeChatId) {
      setDocuments([]);
      setMessages([]);
      return;
    }

    void loadActiveChatData(activeChatId);
  }, [user, activeChatId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, asking]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId],
  );

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) => d.title.toLowerCase().includes(q) || d.fileName.toLowerCase().includes(q),
    );
  }, [documents, docSearch]);

  const totalChunks = useMemo(
    () => documents.reduce((sum, d) => sum + d.chunkCount, 0),
    [documents],
  );

  async function initializeChats() {
    setChatsLoadError(null);
    try {
      let existing = await listChats();
      if (existing.length === 0) {
        const first = await createChat('General');
        existing = [first];
      }
      setChats(existing);
      setActiveChatId((curr) =>
        curr && existing.some((c) => c.id === curr) ? curr : existing[0].id,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load chats';
      setChatsLoadError(msg);
      setChatError(msg);
    }
  }

  async function refreshChats(selectChatId?: string) {
    const latest = await listChats();
    setChats(latest);
    if (selectChatId) {
      setActiveChatId(selectChatId);
    } else if (latest.length > 0 && (!activeChatId || !latest.some((c) => c.id === activeChatId))) {
      setActiveChatId(latest[0].id);
    } else if (latest.length === 0) {
      setActiveChatId(null);
    }
  }

  async function loadActiveChatData(chatId: string) {
    setLoadingChatData(true);
    setDocError(null);
    setChatError(null);
    try {
      const [docs, msgs] = await Promise.all([listDocuments(chatId), listChatMessages(chatId)]);
      setDocuments(docs);
      setMessages(msgs);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to load chat data');
    } finally {
      setLoadingChatData(false);
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const authed =
        authMode === 'login' ? await login(email, password) : await register(email, password);
      setUser(authed);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    await logout();
    setUser(null);
  }

  async function handleCreateChat() {
    if (creatingChat) return;
    setCreatingChat(true);
    setChatError(null);
    try {
      const nextNum = chats.length + 1;
      const created = await createChat(`Chat ${nextNum}`);
      await refreshChats(created.id);
      setSelectedFile(null);
      setTitle('');
      setDocSearch('');
      setMobilePanel('chat');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not create chat');
    } finally {
      setCreatingChat(false);
    }
  }

  async function handleRenameSubmit(chatId: string) {
    const trimmed = renameText.trim();
    if (!trimmed) {
      setRenamingChatId(null);
      return;
    }
    try {
      await renameChat(chatId, trimmed);
      setRenamingChatId(null);
      await refreshChats();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not rename chat');
    }
  }

  async function handleDeleteChat(chatId: string) {
    setDeletingChatId(chatId);
    try {
      await deleteChat(chatId);
      setConfirmDeleteChatId(null);
      let remaining = await listChats();
      if (remaining.length === 0) {
        const fresh = await createChat('General');
        remaining = [fresh];
      }
      setChats(remaining);
      if (activeChatId === chatId) {
        setActiveChatId(remaining[0].id);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not delete chat');
    } finally {
      setDeletingChatId(null);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setSelectedFile(file);
      setDocError(null);
    }
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || uploading) return;
    setDocError(null);
    setUploading(true);
    try {
      let targetChatId = activeChatId;
      if (!targetChatId) {
        const created = await createChat('General');
        targetChatId = created.id;
        await refreshChats(targetChatId);
      }
      await uploadDocument(targetChatId, selectedFile, title);
      setTitle('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await Promise.all([loadActiveChatData(targetChatId), refreshChats(targetChatId)]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  function triggerVersionUpload(docId: string) {
    setReplacingDocId(docId);
    versionInputRef.current?.click();
  }

  async function handleVersionSelected(file: File | undefined) {
    if (!file || !replacingDocId || !activeChatId) return;
    setDocError(null);
    try {
      await uploadNewVersion(activeChatId, replacingDocId, file);
      await Promise.all([loadActiveChatData(activeChatId), refreshChats()]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Version upload failed');
    } finally {
      setReplacingDocId(null);
      if (versionInputRef.current) versionInputRef.current.value = '';
    }
  }

  async function handleDeleteDoc(docId: string) {
    if (!activeChatId) return;
    setDocError(null);
    setDeletingDocId(docId);
    try {
      await deleteDocument(activeChatId, docId);
      setConfirmDeleteDocId(null);
      await Promise.all([loadActiveChatData(activeChatId), refreshChats()]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingDocId(null);
    }
  }

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || asking || !activeChatId) return;
    setChatError(null);
    setAsking(true);

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      chatId: activeChatId,
      role: 'user',
      content: trimmed,
      isNotFound: false,
      createdAt: new Date().toISOString(),
      citations: [],
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setQuestion('');

    try {
      await askQuestion(activeChatId, trimmed);
      const [latest] = await Promise.all([listChatMessages(activeChatId), refreshChats()]);
      setMessages(latest);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Chat request failed');
      const latest = await listChatMessages(activeChatId).catch(() => null);
      if (latest) setMessages(latest);
    } finally {
      setAsking(false);
    }
  }

  function handleAsk(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuestion(question);
    }
  }

  async function handleCopyQuote(key: string, quote: string) {
    try {
      await navigator.clipboard.writeText(quote);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm gap-2.5">
        <Spinner className="w-4 h-4 text-slate-700" />
        <span>Restoring private session...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-100 via-slate-50 to-slate-100 px-4 py-10">
        <div className="w-full max-w-[420px]">
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-lg shadow-slate-200/60 p-8">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-xs">
                <ShieldCheckIcon className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                  Private Document Chat
                </h1>
                <p className="text-xs text-slate-500">Decision-grade RAG workspace</p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 transition cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 transition cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900 transition"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900 transition"
                />
              </div>

              {authError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full rounded-xl bg-slate-900 text-white py-2.5 text-sm font-medium hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {authSubmitting && <Spinner className="w-4 h-4" />}
                <span>
                  {authSubmitting
                    ? 'Authenticating...'
                    : authMode === 'login'
                      ? 'Sign in to workspace'
                      : 'Create private workspace'}
                </span>
              </button>
            </form>
          </div>

          <div className="mt-4 flex items-center justify-center gap-4 text-[11px] text-slate-500">
            <span>Cookie-isolated</span>
            <span className="text-slate-300">•</span>
            <span>Current version only</span>
            <span className="text-slate-300">•</span>
            <span>Verified quotes or &ldquo;not found&rdquo;</span>
          </div>
        </div>
      </div>
    );
  }

  const userInitial = user.email.charAt(0).toUpperCase();

  return (
    <div className="h-screen flex flex-col bg-slate-50">
      <header className="h-14 shrink-0 border-b border-slate-200/90 bg-white/95 backdrop-blur px-4 md:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheckIcon className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-semibold tracking-tight text-slate-900 truncate">
              Private Document Chat
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/90 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Verified Citations Only
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 pl-1.5 pr-3 py-1">
            <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-semibold flex items-center justify-center">
              {userInitial}
            </span>
            <span className="hidden sm:inline text-xs font-medium text-slate-700 max-w-[180px] truncate">
              {user.email}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Mobile navigation tabs */}
      {chatsLoadError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-700 flex items-center justify-between gap-3">
          <span>
            Could not load chats ({chatsLoadError}). Make sure the API is restarted and database is reachable.
          </span>
          <button
            type="button"
            onClick={() => void initializeChats()}
            className="shrink-0 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
      <div className="md:hidden grid grid-cols-3 border-b border-slate-200 bg-white text-xs font-medium">
        <button
          type="button"
          onClick={() => setMobilePanel('chats')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'chats'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Chats ({chats.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('chat')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'chat'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Chat
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('docs')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'docs'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Docs ({documents.length})
        </button>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[248px_1fr_330px]">
        {/* Left: Chats sidebar */}
        <aside
          className={`${
            mobilePanel === 'chats' ? 'flex' : 'hidden md:flex'
          } border-r border-slate-200/90 bg-slate-100/70 flex-col min-h-0`}
        >
          <div className="p-3.5 border-b border-slate-200/80">
            <button
              type="button"
              onClick={() => void handleCreateChat()}
              disabled={creatingChat}
              className="w-full rounded-xl bg-slate-900 text-white py-2 px-3 text-xs font-medium hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
            >
              {creatingChat ? <Spinner className="w-3.5 h-3.5" /> : <PlusIcon className="w-4 h-4" />}
              <span>New Chat</span>
            </button>
          </div>

          <div className="px-3.5 pt-3 pb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Your Chats ({chats.length})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-1">
            {chats.map((chat) => {
              const isActive = chat.id === activeChatId;
              const isRenaming = renamingChatId === chat.id;
              const isConfirmingDelete = confirmDeleteChatId === chat.id;

              return (
                <div
                  key={chat.id}
                  onClick={() => {
                    if (!isRenaming && !isConfirmingDelete) {
                      setActiveChatId(chat.id);
                      setMobilePanel('chat');
                    }
                  }}
                  className={`group rounded-xl px-3 py-2.5 transition cursor-pointer border ${
                    isActive
                      ? 'bg-white border-slate-200 shadow-2xs text-slate-900'
                      : 'border-transparent hover:bg-white/70 text-slate-700'
                  }`}
                >
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRenameSubmit(chat.id);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={200}
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onBlur={() => void handleRenameSubmit(chat.id)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium truncate">{chat.title}</span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 tabular-nums">
                          {chat.documentCount}d
                        </span>
                      </div>

                      <div
                        className={`mt-1.5 flex items-center gap-2 text-[10px] ${
                          isActive || isConfirmingDelete
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        } transition`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDeleteChat(chat.id)}
                              disabled={deletingChatId === chat.id}
                              className="rounded bg-rose-600 px-2 py-0.5 font-medium text-white hover:bg-rose-700 cursor-pointer"
                            >
                              {deletingChatId === chat.id ? 'Deleting...' : 'Delete all'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteChatId(null)}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingChatId(chat.id);
                                setRenameText(chat.title);
                              }}
                              className="text-slate-500 hover:text-slate-900 cursor-pointer"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteChatId(chat.id)}
                              className="text-slate-400 hover:text-rose-600 ml-auto cursor-pointer"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center: Active chat conversation */}
        <main
          className={`${
            mobilePanel === 'chat' ? 'flex' : 'hidden md:flex'
          } flex-col min-h-0 bg-[radial-gradient(circle_at_top,_rgba(241,245,249,0.7),_transparent_70%)]`}
        >
          <div className="h-12 shrink-0 border-b border-slate-200/80 bg-white/80 backdrop-blur px-4 md:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {activeChat?.title ?? 'Select a chat'}
              </span>
              {activeChat && (
                <button
                  type="button"
                  onClick={() => {
                    setRenamingChatId(activeChat.id);
                    setRenameText(activeChat.title);
                    setMobilePanel('chats');
                  }}
                  className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Rename
                </button>
              )}
            </div>
            <div className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
              {documents.length} {documents.length === 1 ? 'doc' : 'docs'} · {totalChunks} chunks
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
            <div className="max-w-3xl mx-auto space-y-5">
              {loadingChatData ? (
                <div className="flex items-center justify-center py-16 text-xs text-slate-500 gap-2">
                  <Spinner className="w-4 h-4 text-slate-600" />
                  <span>Loading chat &amp; documents...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="mt-8 md:mt-14 text-center space-y-6">
                  <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-2xs">
                    <ShieldCheckIcon className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Isolated to &ldquo;{activeChat?.title ?? 'this chat'}&rdquo;</span>
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                      Ask high-trust questions in this chat
                    </h2>
                    <p className="text-sm text-slate-500 max-w-lg mx-auto leading-relaxed">
                      This conversation searches only the current versions of documents uploaded to{' '}
                      <span className="font-medium text-slate-700">
                        {activeChat?.title ?? 'this chat'}
                      </span>
                      . Every claim requires a server-verified quote; otherwise it returns{' '}
                      <code className="rounded bg-amber-100/80 px-1.5 py-0.5 text-xs font-mono text-amber-900">
                        not found
                      </code>
                      .
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
                    {[
                      {
                        title: 'Per-chat document vault',
                        desc: 'Each chat holds its own independent set of documents.',
                      },
                      {
                        title: 'Verified quotes only',
                        desc: 'Every claim links to an exact quote verified in the database.',
                      },
                      {
                        title: 'Complete delete',
                        desc: 'Deleting a file or chat removes chunks, vectors, and quotes.',
                      },
                    ].map((card) => (
                      <div
                        key={card.title}
                        className="rounded-xl border border-slate-200/80 bg-white/90 p-3.5 shadow-2xs"
                      >
                        <div className="text-xs font-semibold text-slate-900">{card.title}</div>
                        <div className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                          {card.desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                        msg.role === 'user'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : msg.isNotFound
                            ? 'bg-amber-50/90 border border-amber-200/90 text-amber-950 w-full sm:w-auto'
                            : 'bg-white border border-slate-200/90 text-slate-800 shadow-xs w-full'
                      }`}
                    >
                      {msg.role === 'assistant' && msg.isNotFound ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="inline-flex items-center rounded-md bg-amber-200/70 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-900">
                            not found
                          </span>
                          <span className="text-xs text-amber-900/90">
                            No server-verified evidence was found in this chat&apos;s current documents.
                          </span>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      )}

                      {msg.role === 'assistant' && msg.citations.length > 0 && (
                        <div className="mt-3.5 pt-3 border-t border-slate-100 space-y-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                            <ShieldCheckIcon className="w-3.5 h-3.5" />
                            <span>Server-Verified Citations ({msg.citations.length})</span>
                          </div>
                          <div className="space-y-2">
                            {msg.citations.map((cit, i) => {
                              const key = `${msg.id}-${cit.chunkId}-${i}`;
                              return (
                                <div
                                  key={key}
                                  className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3 text-xs space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-semibold text-slate-900 truncate">
                                        {cit.documentTitle}
                                      </span>
                                      <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                                        v{cit.versionNumber}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyQuote(key, cit.quote)}
                                      className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                                    >
                                      {copiedKey === key ? 'Copied' : 'Copy quote'}
                                    </button>
                                  </div>
                                  <blockquote className="border-l-2 border-emerald-400 pl-2.5 text-slate-600 leading-relaxed">
                                    &ldquo;{cit.quote}&rdquo;
                                  </blockquote>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="mt-1 px-1 text-[10px] text-slate-400 tabular-nums">
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>
                ))
              )}

              {asking && (
                <div className="flex items-start">
                  <div className="rounded-2xl bg-white border border-slate-200/90 px-4 py-3 text-xs text-slate-600 shadow-xs flex items-center gap-2.5">
                    <Spinner className="w-3.5 h-3.5 text-slate-700" />
                    <span>Retrieving current chunks &amp; verifying citations...</span>
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </div>

          <div className="border-t border-slate-200/90 bg-white/95 backdrop-blur px-4 md:px-8 py-3.5">
            <form onSubmit={handleAsk} className="max-w-3xl mx-auto space-y-2">
              {chatError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700 flex items-center justify-between gap-2">
                  <span>{chatError}</span>
                  <button
                    type="button"
                    onClick={() => setChatError(null)}
                    className="text-rose-500 hover:text-rose-800 font-medium cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2.5 rounded-2xl border border-slate-300 bg-white px-3.5 py-2 focus-within:ring-2 focus-within:ring-slate-900/15 focus-within:border-slate-900 shadow-2xs transition">
                <textarea
                  rows={1}
                  maxLength={2000}
                  disabled={!activeChatId}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={
                    documents.length === 0
                      ? 'Upload a document to this chat vault, then ask...'
                      : `Ask a question in "${activeChat?.title ?? 'this chat'}"...`
                  }
                  className="flex-1 resize-none bg-transparent py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none max-h-36"
                />
                <div className="flex items-center gap-2 shrink-0 pb-0.5">
                  <span className="hidden sm:inline text-[10px] text-slate-400 tabular-nums">
                    {question.length}/2000
                  </span>
                  <button
                    type="submit"
                    disabled={!activeChatId || asking || !question.trim()}
                    className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 active:scale-[0.98] transition disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{asking ? 'Searching' : 'Ask'}</span>
                    <SendIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </form>
          </div>
        </main>

        {/* Right: Per-chat Document Vault */}
        <aside
          className={`${
            mobilePanel === 'docs' ? 'flex' : 'hidden md:flex'
          } border-l border-slate-200/90 bg-white flex-col min-h-0`}
        >
          <div className="p-4 border-b border-slate-200/80 space-y-3">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 truncate">
                Vault · {activeChat?.title ?? 'Chat'}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">.txt, .md, or .pdf · max 10 MB</p>
              <p className="text-[10px] text-amber-700/90 mt-1">
                Note: Gemini free-tier API calls may be used by Google to improve products.
              </p>
            </div>

            <form onSubmit={handleUpload} className="space-y-2.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-xl border border-dashed p-3.5 text-center transition cursor-pointer ${
                  isDragging
                    ? 'border-slate-900 bg-slate-100/80'
                    : selectedFile
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] ?? null;
                    setSelectedFile(picked);
                    setDocError(null);
                    e.currentTarget.value = '';
                  }}
                />
                {selectedFile ? (
                  <div className="flex items-center justify-between gap-2 text-left">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">
                        {selectedFile.name}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatBytes(selectedFile.size)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1 text-slate-500">
                    <UploadIcon className="w-4 h-4 text-slate-400" />
                    <span className="text-xs font-medium text-slate-700">
                      Drop file here or click to browse
                    </span>
                  </div>
                )}
              </div>

              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional document title"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900 transition"
              />

              <button
                type="submit"
                disabled={!selectedFile || uploading}
                className="w-full rounded-xl bg-slate-900 text-white py-2 text-xs font-medium hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-45 flex items-center justify-center gap-2 cursor-pointer"
              >
                {uploading && <Spinner className="w-3.5 h-3.5" />}
                <span>{uploading ? 'Chunking & embedding...' : 'Upload to This Chat'}</span>
              </button>
            </form>

            {docError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-start justify-between gap-2">
                <span>{docError}</span>
                <button
                  type="button"
                  onClick={() => setDocError(null)}
                  className="text-rose-500 hover:text-rose-800 font-medium"
                >
                  ×
                </button>
              </div>
            )}
          </div>

          <input
            ref={versionInputRef}
            type="file"
            accept=".txt,.md,.pdf"
            className="hidden"
            onChange={(e) => handleVersionSelected(e.target.files?.[0])}
          />

          <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Chat Documents ({documents.length})
            </h3>
          </div>

          {documents.length > 1 && (
            <div className="px-4 pb-2">
              <input
                type="search"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Filter documents..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
              />
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-2.5">
            {documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center my-2">
                <p className="text-xs font-medium text-slate-600">No documents in this chat</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Upload files here to scope Q&amp;A strictly to this chat&apos;s documents.
                </p>
              </div>
            ) : filteredDocuments.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No matching documents.</p>
            ) : (
              filteredDocuments.map((doc) => {
                const badge = fileExtensionBadge(doc.fileName);
                return (
                  <div
                    key={doc.id}
                    className="group rounded-xl border border-slate-200/90 bg-white hover:border-slate-300 shadow-2xs p-3.5 space-y-2.5 transition"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.2 text-[10px] font-semibold tracking-wide ${badge.tone}`}
                          >
                            {badge.label}
                          </span>
                          <span className="font-medium text-sm text-slate-900 truncate">
                            {doc.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {doc.fileName} · {doc.chunkCount} chunks
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                        v{doc.currentVersionNumber}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => triggerVersionUpload(doc.id)}
                        disabled={replacingDocId === doc.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition disabled:opacity-50 cursor-pointer"
                      >
                        {replacingDocId === doc.id ? 'Updating...' : 'New Version'}
                      </button>

                      {confirmDeleteDocId === doc.id ? (
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={() => void handleDeleteDoc(doc.id)}
                            disabled={deletingDocId === doc.id}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 transition disabled:opacity-50 cursor-pointer"
                          >
                            {deletingDocId === doc.id ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDocId(null)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDocId(doc.id)}
                          className="ml-auto rounded-lg border border-transparent px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
