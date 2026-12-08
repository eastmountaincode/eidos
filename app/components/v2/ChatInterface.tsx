"use client";

import { ArrowUp, FileText, LoaderCircle, Paperclip, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useChatConversation } from './useChatConversation';
import { ChatModelPicker } from './ChatModelPicker';
import { turnSettings } from '@/lib/chat-settings';
import { chatSettingsLabel, isLocalChatModel } from '../../../shared/chat-settings.mjs';
import { attachmentAccept, fileSize, savedAttachments } from '../../../shared/chat-attachments.mjs';
import { useChatAttachments } from './useChatAttachments';
import { ChatAttachments } from './ChatAttachments';
import { useChatScroll } from './useChatScroll';
import { ChatMarkdown } from './ChatMarkdown';

export function ChatInterface({ conversationId = 'main', navigation }: { conversationId?: string; navigation?: ReactNode }) {
  const draftKey = `eidos-chat-draft:${conversationId}`;
  const [draft, setDraft] = useState('');
  const chat = useChatConversation(conversationId);
  const attachments = useChatAttachments(conversationId);
  useEffect(() => {
    try { setDraft(sessionStorage.getItem(draftKey) || ''); } catch { /* Optional draft recovery. */ }
  }, [draftKey]);
  function changeDraft(value: string) {
    setDraft(value);
    try { if (value) sessionStorage.setItem(draftKey, value); else sessionStorage.removeItem(draftKey); } catch { /* Optional draft recovery. */ }
  }
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { scrollRef, contentRef, followLatest, pauseFollowing } = useChatScroll();
  const active = chat.turns.find((turn) => turn.status === 'queued' || turn.status === 'running');
  const last = chat.turns.at(-1);
  const pending = chat.pending && !chat.turns.some((turn) => turn.id === chat.pending?.id) ? chat.pending : null;
  const local = isLocalChatModel((pending?.settings || chat.settings).model);
  const localFilesBlocked = local && attachments.uploads.length > 0;
  const selectedOnline = local ? chat.localOnline : chat.online;

  async function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = draft.trim();
    if ((!text && !attachments.ready.length) || attachments.blocked || localFilesBlocked || active || chat.sending || pending || !chat.loaded) return;
    followLatest();
    changeDraft('');
    const files = attachments.ready;
    // send() synchronously stores the pending envelope before draft files are cleared.
    const delivery = chat.send(text, undefined, files);
    attachments.clear();
    await delivery;
    inputRef.current?.focus({ preventScroll: true });
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  async function loadOlder() {
    const container = scrollRef.current;
    const height = container?.scrollHeight || 0;
    const top = container?.scrollTop || 0;
    pauseFollowing();
    await chat.loadOlder();
    requestAnimationFrame(() => {
      if (container) container.scrollTop = top + container.scrollHeight - height;
    });
  }

  return (
    <section aria-label="Chat" data-conversation={conversationId} className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(event) => { if (!local && event.dataTransfer.types.includes('Files')) { event.preventDefault(); dragDepth.current++; setDragging(true); } }}
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDragLeave={(event) => { event.preventDefault(); if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }}
      onDrop={(event) => { event.preventDefault(); dragDepth.current = 0; setDragging(false); if (!local && !pending && !chat.sending) attachments.add(Array.from(event.dataTransfer.files)); }}>
      {dragging ? <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-md border border-dashed border-foreground bg-background/95 text-sm">Drop files here</div> : null}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 sm:px-7">
        {navigation || <h1 className="text-sm font-semibold text-foreground">Chat</h1>}
        {chat.loaded && !selectedOnline ? <span className="text-[12px] text-muted-foreground">{local ? 'Local runner offline' : 'Agent offline'}</span> : null}
      </header>

      <div className="eidos-v2-scroll min-h-0 flex-1 overflow-y-auto px-4 sm:px-8" ref={scrollRef}
        role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions text">
        <div ref={contentRef} className="flex min-h-full flex-col">
        {chat.turns.length || pending ? (
          <div className="mx-auto w-full max-w-[800px] shrink-0 py-8 sm:py-10">
            {chat.hasOlder ? <button className="mx-auto mb-7 block text-[13px] text-muted-foreground hover:text-foreground disabled:opacity-50" disabled={chat.loadingOlder} onClick={() => void loadOlder()} type="button">
              {chat.loadingOlder ? 'Loading' : 'Earlier messages'}
            </button> : null}
            <ol className="flex flex-col gap-7">
              {chat.turns.map((turn) => (
                <li className="space-y-5" id={`turn-${turn.id}`} key={turn.id}>
                  <div className="flex justify-end"><div title={turnSettings(turn) ? chatSettingsLabel(turnSettings(turn)!) : undefined} className="max-w-[min(85%,620px)] whitespace-pre-wrap break-words rounded-md bg-secondary px-4 py-3 text-[14px] leading-[1.6] text-foreground sm:px-5 sm:text-[15px]">
                    <span className="sr-only">You: </span>{turn.prompt}
                    <ChatAttachments files={savedAttachments(turn.attachments_json)} />
                  </div></div>
                  {turn.response ? <div className="min-w-0 max-w-[720px] px-1 text-[14px] leading-[1.75] text-foreground sm:text-[15px]">
                    {turn.model ? <p className="mb-1 text-[11px] text-muted-foreground">{chatSettingsLabel({ model: turn.model, speed: turnSettings(turn)?.speed || 'standard' })}</p> : null}
                    <span className="sr-only">Eidos: </span><ChatMarkdown>{turn.response}</ChatMarkdown>
                  </div> : null}
                  {turn.status === 'queued' || turn.status === 'running' ? <div className="flex items-center gap-2 px-1 text-[13px] text-muted-foreground" role="status">
                    <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                    {turn.status === 'running' ? 'Thinking' : (isLocalChatModel(turnSettings(turn)?.model) ? chat.localOnline : chat.online) ? 'Sending to Eidos' : 'Waiting for Eidos to reconnect'}
                  </div> : null}
                  {turn.status === 'failed' ? <div className="space-y-2 px-1 text-[13px] text-destructive">
                    <p>{turn.error || 'Eidos could not finish this reply.'}</p>
                    {turn.id === last?.id ? <button className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground disabled:opacity-40" disabled={Boolean(active) || chat.sending || Boolean(pending)} onClick={() => void chat.send(turn.prompt, turn)} type="button">
                      <RotateCcw aria-hidden="true" className="size-3.5" />Try again
                    </button> : null}
                  </div> : null}
                </li>
              ))}
              {pending ? <li className="space-y-2">
                <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-md bg-secondary px-4 py-3 text-[15px] leading-relaxed text-foreground">{pending.prompt}<ChatAttachments files={pending.attachments} /></div></div>
                <div className="text-right text-[12px] text-muted-foreground">
                  {chat.sending ? 'Sending' : <button type="button" onClick={() => void chat.send(pending.prompt)}>Confirm delivery</button>}
                </div>
              </li> : null}
            </ol>
          </div>
        ) : (
          <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-5 pb-10">
            {chat.loaded ? <>
              <h2 className="eidos-v2-wordmark text-[38px] leading-none tracking-[-0.035em] text-foreground sm:text-[42px]">Eidos</h2>
            </> : <LoaderCircle aria-label="Loading conversation" className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none" />}
          </div>
        )}
        </div>
      </div>

      <div className="eidos-v2-composer shrink-0 bg-background px-3 pt-2 sm:px-7">
        {chat.error ? <p className="mx-auto mb-3 max-w-[800px] px-2 text-[13px] text-destructive" role="alert">{chat.error}</p> : null}
        {attachments.error ? <p className="mx-auto mb-2 max-w-[800px] px-2 text-[12px] text-destructive" role="alert">{attachments.error}</p> : null}
        {localFilesBlocked ? <p className="mx-auto mb-2 max-w-[800px] px-2 text-[12px] text-destructive" role="alert">Remove the files or choose a hosted model. Qwen9 file support is not connected yet.</p> : null}
        <form className="mx-auto w-full max-w-[800px]" onSubmit={(event) => void send(event)}>
          <div className="rounded-md border border-border bg-white p-2 shadow-none focus-within:border-ring sm:p-3">
            {attachments.uploads.length ? <ul aria-label="Attachments" className="flex flex-wrap gap-2 px-2 pt-1">
              {attachments.uploads.map((item) => <li key={item.key} className="flex max-w-full items-center gap-2 rounded-sm border border-border px-2 py-1.5 text-[12px]">
                {item.attachment || item.error ? <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin" />}
                <span className="min-w-0"><span className="block max-w-[180px] truncate">{item.name}</span>
                  <span className={item.error ? 'block max-w-[240px] text-destructive' : 'block text-muted-foreground'} role="status">{item.error || (item.attachment ? fileSize(item.size) : `Uploading ${item.progress}%`)}</span></span>
                {item.error ? <button type="button" aria-label={`Retry ${item.name}`} onClick={() => void attachments.retry(item)} className="p-1"><RotateCcw className="size-3.5" /></button> : null}
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => attachments.remove(item.key)} className="shrink-0 p-1 text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
              </li>)}
            </ul> : null}
            <label className="sr-only" htmlFor="eidos-message">Message Eidos</label>
            <textarea className="eidos-v2-textarea block max-h-40 min-h-[48px] w-full resize-none bg-transparent px-2 pt-2 text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground sm:px-3"
              id="eidos-message" maxLength={20000} onChange={(event) => changeDraft(event.target.value)} onKeyDown={onComposerKeyDown}
              onPaste={(event) => { const files = Array.from(event.clipboardData.files); if (files.length && !local && !pending && !chat.sending) { event.preventDefault(); attachments.add(files); } }}
              placeholder="Message Eidos" ref={inputRef} rows={2} value={draft} />
            <div className="flex flex-wrap items-center gap-1 px-1 pb-1 sm:gap-2 sm:px-2">
              <input type="file" id="eidos-files" ref={fileRef} className="hidden" multiple accept={attachmentAccept} onChange={(event) => { attachments.add(Array.from(event.target.files || [])); event.target.value = ''; }} />
              <button type="button" aria-label="Attach files" title="Attach files / up to 25 MB each" disabled={local || !chat.loaded || chat.sending || Boolean(pending)} onClick={() => fileRef.current?.click()}
                className="grid size-8 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><Paperclip aria-hidden="true" className="size-4" /></button>
              <ChatModelPicker settings={pending?.settings || chat.settings}
                disabled={!chat.loaded || chat.sending || Boolean(pending)} onChange={chat.changeSettings} />
              <button aria-label="Send message" className="ml-auto grid size-9 shrink-0 place-items-center rounded-sm bg-primary text-white transition hover:bg-primary/85 disabled:bg-secondary disabled:text-muted-foreground"
                disabled={(!draft.trim() && !attachments.ready.length) || attachments.blocked || localFilesBlocked || !chat.loaded || Boolean(active) || chat.sending || Boolean(pending)} type="submit">
                <ArrowUp aria-hidden="true" className="size-[18px]" strokeWidth={2} />
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
