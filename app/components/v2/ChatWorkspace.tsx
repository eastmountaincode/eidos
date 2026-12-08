"use client";

import { ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChatInterface } from './ChatInterface';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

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

export function ChatWorkspace({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  const [chats, setChats] = useState<Conversation[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const alive = useRef(false);
  const mutation = useRef(false);
  const refreshVersion = useRef(0);
  const nextBefore = useRef<number | undefined>(undefined);
  const current = chats.find(chat => chat.id === conversationId);
  const title = current?.title || (conversationId === 'main' ? 'Main chat' : 'Chat');

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    try {
      const result = await requestChats<ChatList>();
      if (!alive.current || version !== refreshVersion.current) return;
      nextBefore.current = result.has_more ? result.conversations.at(-1)?.seq : undefined;
      setChats(previous => [...result.conversations, ...previous.filter(chat => !result.conversations.some(next => next.id === chat.id))]);
      setHasMore(result.has_more);
      setError('');
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not load your chats.'); }
  }, []);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('eidos-chat-refresh', onFocus);
    return () => { alive.current = false; window.removeEventListener('focus', onFocus); window.removeEventListener('eidos-chat-refresh', onFocus); };
  }, [refresh]);
  useEffect(() => { setRenaming(false); }, [conversationId]);

  function select(id: string) { setRenaming(false); router.push(id === 'main' ? '/' : `/?chat=${encodeURIComponent(id)}`); }

  async function create() {
    if (mutation.current) return;
    mutation.current = true; setBusy(true); setError('');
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
    if (mutation.current || !name.trim()) return;
    mutation.current = true; setBusy(true); setError('');
    try {
      const result = await requestChats<{ conversation: Conversation }>('PATCH', { id: conversationId, title: name.trim() });
      if (alive.current) { setChats(previous => previous.map(chat => chat.id === result.conversation.id ? result.conversation : chat)); setRenaming(false); }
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

  const navigation = <div className="flex min-w-0 flex-1 items-center gap-3">
    {renaming ? <form className="flex min-w-0 items-center gap-2" onSubmit={event => void rename(event)}>
      <input aria-label="Chat name" autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setRenaming(false); }} className="min-w-0 max-w-[240px] border-b border-border bg-transparent text-base outline-none" />
      <button type="submit" disabled={busy || !name.trim()} className="text-[12px] disabled:opacity-40">Save</button>
      <button type="button" onClick={() => setRenaming(false)} className="text-[12px] text-muted-foreground">Cancel</button>
    </form> : <>
      <DropdownMenu onOpenChange={open => { if (open) void refresh(); }}>
        <DropdownMenuTrigger aria-label="Choose chat" className="flex min-w-0 max-w-[min(55vw,420px)] items-center gap-1 text-sm font-medium">
          <span className="truncate">{title}</span><ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={12} className="max-h-[min(60dvh,480px)] w-[min(85vw,320px)] overflow-y-auto">
          <DropdownMenuRadioGroup aria-label="Chats" value={conversationId} onValueChange={select}>
            {!current ? <DropdownMenuRadioItem value={conversationId}>{title}</DropdownMenuRadioItem> : null}
            {chats.map(chat => <DropdownMenuRadioItem key={chat.id} value={chat.id}><span className="truncate">{chat.title}</span></DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          {hasMore ? <DropdownMenuItem disabled={busy} onSelect={event => { event.preventDefault(); void older(); }}>Earlier chats</DropdownMenuItem> : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!current || busy} onSelect={() => { setName(title); setRenaming(true); }}>Rename chat</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" disabled={busy} onClick={() => void create()} className="shrink-0 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-40">New chat</button>
    </>}
  </div>;

  return <div className="flex h-full min-h-0 flex-col">
    {error ? <p role="alert" className="px-4 py-2 text-[12px] text-destructive">{error} <button type="button" onClick={() => void refresh()}>Retry</button></p> : null}
    <div className="min-h-0 flex-1"><ChatInterface key={conversationId} conversationId={conversationId} navigation={navigation} /></div>
  </div>;
}
