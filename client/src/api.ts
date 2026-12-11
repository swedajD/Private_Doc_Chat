export interface AuthUser {
  id: string;
  email: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  documentCount: number;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentSummary {
  id: string;
  chatId: string;
  title: string;
  currentVersionNumber: number;
  fileName: string;
  contentType: string;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Citation {
  documentId: string;
  documentVersionId: string;
  chunkId: string;
  documentTitle: string;
  versionNumber: number;
  pageNumber: number | null;
  quote: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant';
  content: string;
  isNotFound: boolean;
  createdAt: string;
  citations: Citation[];
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore non-JSON error body
  }
  return `Request failed (${res.status})`;
}

export async function getMe(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/me', { credentials: 'include' });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AuthUser;
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AuthUser;
}

export async function register(email: string, password: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AuthUser;
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
}

export async function listChats(): Promise<ChatSummary[]> {
  const res = await fetch('/api/chats', { credentials: 'include' });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatSummary[];
}

export async function createChat(title?: string): Promise<ChatSummary> {
  const res = await fetch('/api/chats', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: title ?? '' }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatSummary;
}

export async function renameChat(chatId: string, title: string): Promise<ChatSummary> {
  const res = await fetch(`/api/chats/${chatId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatSummary;
}

export async function deleteChat(chatId: string): Promise<void> {
  const res = await fetch(`/api/chats/${chatId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function listDocuments(chatId: string): Promise<DocumentSummary[]> {
  const res = await fetch(`/api/chats/${chatId}/documents`, { credentials: 'include' });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary[];
}

export async function uploadDocument(
  chatId: string,
  file: File,
  title: string,
): Promise<DocumentSummary> {
  const form = new FormData();
  form.append('file', file);
  if (title.trim()) form.append('title', title.trim());

  const res = await fetch(`/api/chats/${chatId}/documents`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary;
}

export async function uploadNewVersion(
  chatId: string,
  documentId: string,
  file: File,
): Promise<DocumentSummary> {
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(`/api/chats/${chatId}/documents/${documentId}/versions`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary;
}

export async function deleteDocument(chatId: string, documentId: string): Promise<void> {
  const res = await fetch(`/api/chats/${chatId}/documents/${documentId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function listChatMessages(chatId: string): Promise<ChatMessage[]> {
  const res = await fetch(`/api/chats/${chatId}/messages`, { credentials: 'include' });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatMessage[];
}

export async function askQuestion(chatId: string, question: string): Promise<ChatMessage> {
  const res = await fetch(`/api/chats/${chatId}/ask`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatMessage;
}
