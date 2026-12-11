import { useState } from 'react';
import { ChatSummary } from '../api';
import { PlusIcon, Spinner } from './Icons';

interface ChatsSidebarProps {
  visibleOnMobile: boolean;
  chats: ChatSummary[];
  activeChatId: string | null;
  creatingChat: boolean;
  renamingChatId: string | null;
  renameText: string;
  onStartRename: (chatId: string, currentTitle: string) => void;
  onRenameTextChange: (value: string) => void;
  onSubmitRename: (chatId: string) => void;
  onSelectChat: (chatId: string) => void;
  onCreateChat: () => void;
  onDeleteChat: (chatId: string) => Promise<void>;
}

export function ChatsSidebar({
  visibleOnMobile,
  chats,
  activeChatId,
  creatingChat,
  renamingChatId,
  renameText,
  onStartRename,
  onRenameTextChange,
  onSubmitRename,
  onSelectChat,
  onCreateChat,
  onDeleteChat,
}: ChatsSidebarProps) {
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);

  async function handleConfirmDelete(chatId: string) {
    setDeletingChatId(chatId);
    try {
      await onDeleteChat(chatId);
      setConfirmDeleteChatId(null);
    } finally {
      setDeletingChatId(null);
    }
  }

  return (
    <aside
      className={`${
        visibleOnMobile ? 'flex' : 'hidden md:flex'
      } border-r border-slate-200/90 bg-slate-100/70 flex-col min-h-0`}
    >
      <div className="p-3.5 border-b border-slate-200/80">
        <button
          type="button"
          onClick={onCreateChat}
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
                  onSelectChat(chat.id);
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
                    onSubmitRename(chat.id);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={200}
                    value={renameText}
                    onChange={(e) => onRenameTextChange(e.target.value)}
                    onBlur={() => onSubmitRename(chat.id)}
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
                          onClick={() => void handleConfirmDelete(chat.id)}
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
                          onClick={() => onStartRename(chat.id, chat.title)}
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
  );
}
