import { DragEvent, FormEvent, useMemo, useRef, useState } from 'react';
import { DocumentSummary } from '../api';
import { Spinner, UploadIcon } from './Icons';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileExtensionBadge(fileName: string): { label: string; tone: string } {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return { label: 'PDF', tone: 'bg-rose-50 text-rose-700 border-rose-200/80' };
  if (ext === 'md') return { label: 'MD', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' };
  return { label: 'TXT', tone: 'bg-slate-100 text-slate-700 border-slate-200' };
}

interface DocumentVaultProps {
  visibleOnMobile: boolean;
  activeChatTitle: string;
  documents: DocumentSummary[];
  docError: string | null;
  onDismissError: () => void;
  onUploadDocument: (file: File, title: string) => Promise<void>;
  onUploadVersion: (docId: string, file: File) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
}

export function DocumentVault({
  visibleOnMobile,
  activeChatTitle,
  documents,
  docError,
  onDismissError,
  onUploadDocument,
  onUploadVersion,
  onDeleteDocument,
}: DocumentVaultProps) {
  const [title, setTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [docSearch, setDocSearch] = useState('');
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) => d.title.toLowerCase().includes(q) || d.fileName.toLowerCase().includes(q),
    );
  }, [documents, docSearch]);

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setSelectedFile(file);
      onDismissError();
    }
  }

  async function handleSubmitUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || uploading) return;
    setUploading(true);
    try {
      await onUploadDocument(selectedFile, title);
      setTitle('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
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
    try {
      await onUploadVersion(replacingDocId, file);
    } finally {
      setReplacingDocId(null);
      if (versionInputRef.current) versionInputRef.current.value = '';
    }
  }

  async function handleConfirmDelete(docId: string) {
    setDeletingDocId(docId);
    try {
      await onDeleteDocument(docId);
      setConfirmDeleteDocId(null);
    } finally {
      setDeletingDocId(null);
    }
  }

  return (
    <aside
      className={`${
        visibleOnMobile ? 'flex' : 'hidden md:flex'
      } border-l border-slate-200/90 bg-white flex-col min-h-0`}
    >
      <div className="p-4 border-b border-slate-200/80 space-y-3">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 truncate">
            Vault · {activeChatTitle}
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">.txt, .md, or .pdf · max 10 MB</p>
          <p className="text-[10px] text-amber-700/90 mt-1">
            Note: Gemini free-tier API calls may be used by Google to improve products.
          </p>
        </div>

        <form onSubmit={handleSubmitUpload} className="space-y-2.5">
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
                onDismissError();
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
              onClick={onDismissError}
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
        onChange={(e) => void handleVersionSelected(e.target.files?.[0])}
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
                        onClick={() => void handleConfirmDelete(doc.id)}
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
  );
}
