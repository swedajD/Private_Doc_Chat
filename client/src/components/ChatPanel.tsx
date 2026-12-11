import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { ChatMessage, ChatSummary } from '../api';
import { SendIcon, ShieldCheckIcon, Spinner } from './Icons';

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface ChatPanelProps {
  visibleOnMobile: boolean;
  activeChat: ChatSummary | null;
  documentsCount: number;
  totalChunks: number;
  messages: ChatMessage[];
  loadingChatData: boolean;
  asking: boolean;
  chatError: string | null;
  onDismissError: () => void;
  onRequestRename: (chat: ChatSummary) => void;
  onAsk: (question: string) => Promise<void>;
}

export function ChatPanel({
  visibleOnMobile,
  activeChat,
  documentsCount,
  totalChunks,
  messages,
  loadingChatData,
  asking,
  chatError,
  onDismissError,
  onRequestRename,
  onAsk,
}: ChatPanelProps) {
  const [question, setQuestion] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, asking]);

  async function submit() {
    const trimmed = question.trim();
    if (!trimmed || asking || !activeChat) return;
    setQuestion('');
    await onAsk(trimmed);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submit();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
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

  return (
    <main
      className={`${
        visibleOnMobile ? 'flex' : 'hidden md:flex'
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
              onClick={() => onRequestRename(activeChat)}
              className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Rename
            </button>
          )}
        </div>
        <div className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
          {documentsCount} {documentsCount === 1 ? 'doc' : 'docs'} · {totalChunks} chunks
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
                                  {cit.pageNumber !== null && (
                                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums">
                                      p.{cit.pageNumber}
                                    </span>
                                  )}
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
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto space-y-2">
          {chatError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700 flex items-center justify-between gap-2">
              <span>{chatError}</span>
              <button
                type="button"
                onClick={onDismissError}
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
              disabled={!activeChat}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                documentsCount === 0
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
                disabled={!activeChat || asking || !question.trim()}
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
  );
}
