import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AuthUser,
  ChatMessage,
  DocumentSummary,
  askQuestion,
  deleteDocument,
  getMe,
  listChatMessages,
  listDocuments,
  login,
  logout,
  register,
  uploadDocument,
  uploadNewVersion,
} from './api';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [docError, setDocError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);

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
      setDocuments([]);
      setMessages([]);
      return;
    }

    refreshWorkspace();
  }, [user]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function refreshWorkspace() {
    try {
      const [docs, msgs] = await Promise.all([listDocuments(), listChatMessages()]);
      setDocuments(docs);
      setMessages(msgs);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Failed to load workspace');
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

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    setDocError(null);
    setUploading(true);
    try {
      await uploadDocument(selectedFile, title);
      setTitle('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshWorkspace();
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
    if (!file || !replacingDocId) return;
    setDocError(null);
    try {
      await uploadNewVersion(replacingDocId, file);
      await refreshWorkspace();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Version upload failed');
    } finally {
      setReplacingDocId(null);
      if (versionInputRef.current) versionInputRef.current.value = '';
    }
  }

  async function handleDelete(docId: string) {
    setDocError(null);
    setDeletingDocId(docId);
    try {
      await deleteDocument(docId);
      setConfirmDeleteId(null);
      await refreshWorkspace();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingDocId(null);
    }
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;
    setChatError(null);
    setAsking(true);

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: trimmed,
      isNotFound: false,
      createdAt: new Date().toISOString(),
      citations: [],
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setQuestion('');

    try {
      await askQuestion(trimmed);
      const latest = await listChatMessages();
      setMessages(latest);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Chat request failed');
      const latest = await listChatMessages().catch(() => null);
      if (latest) setMessages(latest);
    } finally {
      setAsking(false);
    }
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Checking session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-sm p-8">
          <h1 className="text-xl font-semibold text-slate-900">Private Document Chat</h1>
          <p className="mt-1 text-sm text-slate-500">
            Grounded answers backed strictly by server-verified citations from your current document versions.
          </p>

          <div className="mt-6 flex rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
              }}
              className={`flex-1 rounded-md py-1.5 transition ${
                authMode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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
              className={`flex-1 rounded-md py-1.5 transition ${
                authMode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            {authError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-lg bg-slate-900 text-white py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {authSubmitting
                ? 'Please wait...'
                : authMode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50">
      <header className="h-14 shrink-0 border-b border-slate-200 bg-white px-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-slate-900">Private Document Chat</span>
          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
            Verified Citations Only
          </span>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-slate-600">{user.email}</span>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[340px_1fr]">
        <aside className="border-r border-slate-200 bg-white flex flex-col min-h-0">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Upload Document</h2>
            <p className="text-xs text-slate-500 mt-0.5">Supports .txt, .md, and .pdf (max 10 MB)</p>

            <form onSubmit={handleUpload} className="mt-3 space-y-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Document title (optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.pdf"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200"
              />
              <button
                type="submit"
                disabled={!selectedFile || uploading}
                className="w-full rounded-lg bg-slate-900 text-white py-1.5 text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {uploading ? 'Indexing...' : 'Upload & Index'}
              </button>
            </form>

            {docError && (
              <div className="mt-2.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-xs text-red-700">
                {docError}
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

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Your Documents ({documents.length})
              </h3>
            </div>

            {documents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No documents uploaded yet. Upload a file above to start chatting.
              </p>
            ) : (
              documents.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 truncate">{doc.title}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {doc.fileName} · {doc.chunkCount} chunks
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      v{doc.currentVersionNumber}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => triggerVersionUpload(doc.id)}
                      disabled={replacingDocId === doc.id}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {replacingDocId === doc.id ? 'Updating...' : 'New Version'}
                    </button>

                    {confirmDeleteId === doc.id ? (
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => handleDelete(doc.id)}
                          disabled={deletingDocId === doc.id}
                          className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deletingDocId === doc.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="ml-auto rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <main className="flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {messages.length === 0 ? (
              <div className="max-w-xl mx-auto mt-16 text-center space-y-2">
                <h2 className="text-lg font-semibold text-slate-800">
                  Ask decisions-grade questions
                </h2>
                <p className="text-sm text-slate-500">
                  Answers are generated exclusively from your uploaded documents&apos; current versions.
                  Every answer requires a server-verified quote; otherwise the system returns{' '}
                  <span className="font-mono text-slate-700">not found</span>.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`max-w-3xl ${msg.role === 'user' ? 'ml-auto' : 'mr-auto'}`}
                >
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-white'
                        : msg.isNotFound
                          ? 'bg-amber-50 border border-amber-200 text-amber-900'
                          : 'bg-white border border-slate-200 text-slate-800 shadow-2xs'
                    }`}
                  >
                    {msg.role === 'assistant' && msg.isNotFound ? (
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-900">
                          not found
                        </span>
                        <span className="text-xs text-amber-800">
                          No verified evidence was found in your current document versions.
                        </span>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    )}

                    {msg.role === 'assistant' && msg.citations.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Server-Verified Citations ({msg.citations.length})
                        </div>
                        {msg.citations.map((cit, i) => (
                          <div
                            key={`${cit.chunkId}-${i}`}
                            className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs"
                          >
                            <div className="font-medium text-slate-800">
                              {cit.documentTitle}{' '}
                              <span className="text-slate-500">(v{cit.versionNumber})</span>
                            </div>
                            <blockquote className="mt-1 border-l-2 border-slate-300 pl-2.5 text-slate-600 italic">
                              &ldquo;{cit.quote}&rdquo;
                            </blockquote>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleAsk}
            className="border-t border-slate-200 bg-white p-4 flex flex-col gap-2"
          >
            {chatError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-xs text-red-700">
                {chatError}
              </div>
            )}
            <div className="flex gap-2.5 max-w-4xl w-full mx-auto">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question about your documents..."
                className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {asking ? 'Searching...' : 'Ask'}
              </button>
            </div>
          </form>
        </main>
      </div>
    </div>
  );
}
