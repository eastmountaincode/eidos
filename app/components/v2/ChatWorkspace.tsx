"use client";

import { PanelLeft } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ChatInterface } from './ChatInterface';
import { ChatSidebar } from './ChatSidebar';

function subscribeMobile(change: () => void) {
  const media = window.matchMedia('(max-width: 767px)');
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}
const mobileSnapshot = () => window.matchMedia('(max-width: 767px)').matches;
const desktopSnapshot = () => false;

// Chat owns its navigation and requests. Nothing here mounts on other sections.
export function ChatWorkspace({ conversationId }: { conversationId: string }) {
  const mobile = useSyncExternalStore(subscribeMobile, mobileSnapshot, desktopSnapshot);
  const [open, setOpen] = useState(false);
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => { setToolbarSlot(document.getElementById('eidos-section-actions')); }, []);
  useEffect(() => { if (!mobile) setOpen(false); }, [mobile]);

  return <div data-chat-workspace className="flex h-full min-h-0 min-w-0">
    {!mobile ? <aside aria-label="Chat sidebar" className="hidden w-[220px] shrink-0 flex-col border-r border-border bg-[#fafafa] md:flex">
      <ChatSidebar conversationId={conversationId} onNavigate={close} />
    </aside> : <>
      {toolbarSlot ? createPortal(<button ref={trigger} type="button" aria-label="Open chats" aria-expanded={open} onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-sm px-2 text-[13px] hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
        <PanelLeft aria-hidden className="size-4" strokeWidth={1.5} />Chats
      </button>, toolbarSlot) : null}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" aria-describedby={undefined} className="eidos-settings eidos-v2 h-dvh w-[min(85vw,280px)] gap-0 bg-[#fafafa] pb-[env(safe-area-inset-bottom)]"
          onEscapeKeyDown={event => { if (document.activeElement?.closest('[data-chat-rename]')) event.preventDefault(); }}
          onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <div className="flex min-h-0 flex-1 flex-col pt-8"><ChatSidebar conversationId={conversationId} onNavigate={close} /></div>
        </SheetContent>
      </Sheet>
    </>}
    <div className="min-h-0 min-w-0 flex-1"><ChatInterface key={conversationId} conversationId={conversationId} /></div>
  </div>;
}
