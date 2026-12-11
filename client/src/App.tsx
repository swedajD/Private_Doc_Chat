import { useEffect, useMemo, useState } from 'react';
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
  logout,
  renameChat,
  uploadDocument,
  uploadNewVersion,
} from './api';
import { AuthScreen } from './components/AuthScreen';
import { ChatPanel } from './components/ChatPanel';
import { ChatsSidebar } from './components/ChatsSidebar';
import { DocumentVault } from './components/DocumentVault';
import { Header, MobilePanel } from './components/Header';
import { Spinner } from './components/Icons';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatsLoadError, setChatsLoadError] = useState<string | null>(null);
  const [creatingChat, setCreatingChat] = useState(false);
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChatData, setLoadingChatData] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const [mobilePanel, setMobilePanel] = useState<MobilePanel>('chat');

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

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId],
  );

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

  async function handleLogout() {
    await logout();
    setUser(null);
  }

  async function handleCreateChat() {
    if (creatingChat) return;
    setCreatingChat(true);
    setChatError(null);
    try {
      const created = await createChat(`Chat ${chats.length + 1}`);
      await refreshChats(created.id);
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
    try {
      await deleteChat(chatId);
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
    }
  }

  async function ensureActiveChatId(): Promise<string> {
    if (activeChatId) return activeChatId;
    const created = await createChat('General');
    await refreshChats(created.id);
    return created.id;
  }

  async function handleUploadDocument(file: File, title: string) {
    setDocError(null);
    try {
      const targetChatId = await ensureActiveChatId();
      await uploadDocument(targetChatId, file, title);
      await Promise.all([loadActiveChatData(targetChatId), refreshChats(targetChatId)]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Upload failed');
      throw err;
    }
  }

  async function handleUploadVersion(docId: string, file: File) {
    if (!activeChatId) return;
    setDocError(null);
    try {
      await uploadNewVersion(activeChatId, docId, file);
      await Promise.all([loadActiveChatData(activeChatId), refreshChats()]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Version upload failed');
    }
  }

  async function handleDeleteDocument(docId: string) {
    if (!activeChatId) return;
    setDocError(null);
    try {
      await deleteDocument(activeChatId, docId);
      await Promise.all([loadActiveChatData(activeChatId), refreshChats()]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleAsk(question: string) {
    if (!activeChatId || asking) return;
    setChatError(null);
    setAsking(true);

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      chatId: activeChatId,
      role: 'user',
      content: question,
      isNotFound: false,
      createdAt: new Date().toISOString(),
      citations: [],
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      await askQuestion(activeChatId, question);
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

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm gap-2.5">
        <Spinner className="w-4 h-4 text-slate-700" />
        <span>Restoring private session...</span>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={setUser} />;
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50">
      <Header
        user={user}
        chatsCount={chats.length}
        documentsCount={documents.length}
        mobilePanel={mobilePanel}
        onSelectMobilePanel={setMobilePanel}
        onLogout={() => void handleLogout()}
      />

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

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[248px_1fr_330px]">
        <ChatsSidebar
          visibleOnMobile={mobilePanel === 'chats'}
          chats={chats}
          activeChatId={activeChatId}
          creatingChat={creatingChat}
          renamingChatId={renamingChatId}
          renameText={renameText}
          onStartRename={(id, currentTitle) => {
            setRenamingChatId(id);
            setRenameText(currentTitle);
          }}
          onRenameTextChange={setRenameText}
          onSubmitRename={(id) => void handleRenameSubmit(id)}
          onSelectChat={(id) => {
            setActiveChatId(id);
            setMobilePanel('chat');
          }}
          onCreateChat={() => void handleCreateChat()}
          onDeleteChat={handleDeleteChat}
        />

        <ChatPanel
          visibleOnMobile={mobilePanel === 'chat'}
          activeChat={activeChat}
          documentsCount={documents.length}
          totalChunks={totalChunks}
          messages={messages}
          loadingChatData={loadingChatData}
          asking={asking}
          chatError={chatError}
          onDismissError={() => setChatError(null)}
          onRequestRename={(chat) => {
            setRenamingChatId(chat.id);
            setRenameText(chat.title);
            setMobilePanel('chats');
          }}
          onAsk={handleAsk}
        />

        <DocumentVault
          visibleOnMobile={mobilePanel === 'docs'}
          activeChatTitle={activeChat?.title ?? 'Chat'}
          documents={documents}
          docError={docError}
          onDismissError={() => setDocError(null)}
          onUploadDocument={handleUploadDocument}
          onUploadVersion={handleUploadVersion}
          onDeleteDocument={handleDeleteDocument}
        />
      </div>
    </div>
  );
}
