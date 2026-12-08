"use client";

import { Pencil, SquarePen } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

type Conversation = { seq: number; id: string; title: string; created_at: string; updated_at: string };
type ChatList = { conversations: Conversation[]; has_more: boolean };

async function requestChats<T>(method = 'GET', body?: unknown, before?: number): Promise<T> {
  const response = await fetch(`/api/chat/conversations${before ? `?before=${before}` : ''}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => null);
  if (response.redirected || response.status === 401) throw new Error('Please sign in again.');
  if (!response.ok || !data) throw new Error(data?.error || 'Could not load your chats.');
  return data;
}

export function ChatSidebar({ conversationId, onNavigate }: { conversationId: string | null; onNavigate: () => void }) {
  const router = useRouter();
  const [chats, setChats] = useState<Conversation[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const alive = useRef(false);
  const mutation = useRef(false);
  const refreshVersion = useRef(0);
  const nextBefore = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    try {
      const result = await requestChats<ChatList>();
      if (!alive.current || version !== refreshVersion.current) return;
      nextBefore.current = result.has_more ? result.conversations.at(-1)?.seq : undefined;
      setChats(previous => [...result.conversations, ...previous.filter(chat => !result.conversations.some(next => next.id === chat.id))].sort((a, b) => b.seq - a.seq));
      setHasMore(result.has_more);
      setLoaded(true);
      setError('');
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not load your chats.'); }
  }, []);
  useEffect(() => {
    alive.current = true;
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('eidos-chat-refresh', onFocus);
    return () => { alive.current = false; window.removeEventListener('focus', onFocus); window.removeEventListener('eidos-chat-refresh', onFocus); };
  }, [refresh]);
  useEffect(() => { setRenaming(null); void refresh(); }, [conversationId, refresh]);

  function select(id: string) { setRenaming(null); onNavigate(); router.push(id === 'main' ? '/' : `/?chat=${encodeURIComponent(id)}`); }

  async function create() {
    if (mutation.current) return;
    mutation.current = true; setBusy(true); setError('');
    refreshVersion.current++;
    // Retain the ID on a network failure so a repeated click cannot create duplicates.
    let id = `chat-${crypto.randomUUID()}`;
    try { id = sessionStorage.getItem('eidos-chat-create-pending') || id; sessionStorage.setItem('eidos-chat-create-pending', id); } catch { /* Optional recovery. */ }
    try {
      const result = await requestChats<{ conversation: Conversation }>('POST', { id });
      try { sessionStorage.removeItem('eidos-chat-create-pending'); } catch { /* Optional storage. */ }
      if (!alive.current) return;
      setChats(previous => [result.conversation, ...previous.filter(chat => chat.id !== id)]);
      select(id);
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not create a chat.'); }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (mutation.current || !renaming || !name.trim()) return;
    const id = renaming;
    mutation.current = true; setBusy(true); setError('');
    refreshVersion.current++;
    try {
      const result = await requestChats<{ conversation: Conversation }>('PATCH', { id, title: name.trim() });
      if (alive.current) { setChats(previous => previous.map(chat => chat.id === result.conversation.id ? result.conversation : chat)); setRenaming(value => value === id ? null : value); }
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not rename the chat.'); }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  }

  async function older() {
    if (busy || nextBefore.current === undefined) return;
    setBusy(true);
    try {
      const version = refreshVersion.current;
      const result = await requestChats<ChatList>('GET', undefined, nextBefore.current);
      if (alive.current && version === refreshVersion.current) {
        nextBefore.current = result.has_more ? result.conversations.at(-1)?.seq : undefined;
        setChats(previous => [...previous, ...result.conversations.filter(chat => !previous.some(old => old.id === chat.id))].sort((a, b) => b.seq - a.seq));
        setHasMore(result.has_more);
      }
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not load earlier chats.'); }
    finally { if (alive.current) setBusy(false); }
  }

  return <nav aria-label="Chats" className="flex min-h-0 flex-1 flex-col px-2 pt-3">
    <button type="button" disabled={busy} onClick={() => void create()} className="mb-4 flex min-h-9 shrink-0 items-center gap-2.5 rounded-sm px-2 text-left text-[13px] hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40">
      <SquarePen aria-hidden className="size-4" strokeWidth={1.5} />New chat
    </button>
    <h2 className="mb-1 shrink-0 px-2 text-[11px] font-medium text-muted-foreground">Chats</h2>
    {error ? <p role="alert" className="px-2 py-2 text-[12px] text-destructive">{error} <button type="button" onClick={() => void refresh()} className="underline">Retry</button></p> : null}
    <div className="eidos-v2-scroll min-h-0 flex-1 overflow-y-auto pb-3">
      {!loaded && !error ? <p role="status" className="px-2 py-2 text-[12px] text-muted-foreground">Loading chats</p> : null}
      <ol className="space-y-0.5">
        {chats.map(chat => <li key={chat.id} data-chat-id={chat.id} className={`group rounded-sm ${conversationId === chat.id ? 'bg-accent' : 'hover:bg-accent/60'}`}>
          {renaming === chat.id ? <form data-chat-rename className="space-y-2 p-2" onSubmit={event => void rename(event)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(null); } }}>
            <input aria-label="Chat name" autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} className="w-full min-w-0 border-b border-ring bg-transparent text-base outline-none" />
            <div className="flex gap-3 text-[12px]">
              <button type="submit" disabled={busy || !name.trim()} className="min-h-8 disabled:opacity-40">Save</button>
              <button type="button" onClick={() => setRenaming(null)} className="min-h-8 text-muted-foreground">Cancel</button>
            </div>
          </form> : <div className="flex min-w-0 items-center">
            <Link href={chat.id === 'main' ? '/' : `/?chat=${encodeURIComponent(chat.id)}`} prefetch={false} aria-current={conversationId === chat.id ? 'page' : undefined} title={chat.title}
              onClick={() => { setRenaming(null); onNavigate(); }} className="min-w-0 flex-1 truncate rounded-sm px-2 py-2 text-[13px] focus-visible:outline-2 focus-visible:outline-ring">
              {chat.title}
            </Link>
            <button type="button" aria-label={`Rename ${chat.title}`} title="Rename chat" disabled={busy} onClick={() => { setName(chat.title); setRenaming(chat.id); }}
              className="eidos-chat-rename grid size-8 shrink-0 place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40">
              <Pencil aria-hidden className="size-3.5" strokeWidth={1.5} />
            </button>
          </div>}
        </li>)}
      </ol>
      {hasMore ? <button type="button" disabled={busy} onClick={() => void older()} className="min-h-9 px-2 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-40">Earlier chats</button> : null}
    </div>
  </nav>;
}
