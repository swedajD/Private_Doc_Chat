export interface AuthUser {
  id: string;
  email: string;
}

export interface DocumentSummary {
  id: string;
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
  quote: string;
}

export interface ChatMessage {
  id: string;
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

export async function listDocuments(): Promise<DocumentSummary[]> {
  const res = await fetch('/api/documents', { credentials: 'include' });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary[];
}

export async function uploadDocument(file: File, title: string): Promise<DocumentSummary> {
  const form = new FormData();
  form.append('file', file);
  if (title.trim()) form.append('title', title.trim());

  const res = await fetch('/api/documents', {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary;
}

export async function uploadNewVersion(documentId: string, file: File): Promise<DocumentSummary> {
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(`/api/documents/${documentId}/versions`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as DocumentSummary;
}

export async function deleteDocument(documentId: string): Promise<void> {
  const res = await fetch(`/api/documents/${documentId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function listChatMessages(): Promise<ChatMessage[]> {
  const res = await fetch('/api/chat/messages', { credentials: 'include' });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatMessage[];
}

export async function askQuestion(question: string): Promise<ChatMessage> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ChatMessage;
}
