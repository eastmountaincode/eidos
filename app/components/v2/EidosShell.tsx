"use client";

import {
  BookOpen,
  Menu,
  MessagesSquare,
  Settings2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ChatSidebar } from './ChatSidebar';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

const sections = [
  { href: "/messages", label: "Messages", Icon: MessagesSquare },
  { href: "/sources", label: "Sources", Icon: BookOpen },
];

function subscribeMobile(change: () => void) {
  const media = window.matchMedia('(max-width: 767px)');
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}
const mobileSnapshot = () => window.matchMedia('(max-width: 767px)').matches;
const desktopSnapshot = () => false;

export function EidosShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const mobile = useSyncExternalStore(subscribeMobile, mobileSnapshot, desktopSnapshot);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useEffect(() => { if (!mobile) setMenuOpen(false); }, [mobile]);
  const requestedChat = searchParams.get('chat');
  const conversationId = pathname === '/' ? (requestedChat && /^[a-zA-Z0-9_-]{1,80}$/.test(requestedChat) ? requestedChat : 'main') : null;
  const wordmark = (
    <Link
      aria-label="Eidos"
      className="eidos-v2-wordmark text-[26px] leading-none tracking-[-0.035em] text-foreground"
      href="/"
      onClick={() => setMenuOpen(false)}
    >
      Eidos
    </Link>
  );
  const navigation = (
    <>
      <nav aria-label="Main navigation" className="grid gap-0.5 px-2">
        {sections.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : undefined}
            onClick={() => setMenuOpen(false)}
            className={`flex h-8 items-center gap-2.5 rounded-sm px-2 text-[13px] ${pathname === href ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
          >
            <Icon className="size-4" strokeWidth={1.5} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <ChatSidebar conversationId={conversationId} onNavigate={closeMenu} />
      <div className="mt-auto p-2">
        <Link
          href="/settings"
          aria-current={pathname === "/settings" ? "page" : undefined}
          className={`flex h-8 items-center gap-2.5 rounded-sm px-2 text-[13px] ${pathname === "/settings" ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
          onClick={() => setMenuOpen(false)}
        >
          <Settings2 className="size-4" strokeWidth={1.5} />
          Settings
        </Link>
      </div>
    </>
  );
  return (
    <div className="eidos-v2 flex h-dvh min-h-[320px] overflow-hidden bg-background text-foreground">
      {!mobile ? <aside aria-label="Sidebar" className="hidden w-[240px] shrink-0 flex-col border-r border-border bg-[#f6f6f6] md:flex">
        <div className="flex h-14 items-center px-4">{wordmark}</div>
        {navigation}
      </aside> : <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="left"
          className="eidos-settings eidos-v2 h-dvh w-[min(85vw,280px)] gap-0 bg-[#f6f6f6] pb-[env(safe-area-inset-bottom)]"
          aria-describedby={undefined}
          onEscapeKeyDown={event => { if (document.activeElement?.closest('[data-chat-rename]')) event.preventDefault(); }}
          onCloseAutoFocus={event => { event.preventDefault(); menuButton.current?.focus(); }}
        >
          <SheetHeader className="h-14 justify-center">
            <SheetTitle className="sr-only">Chats and navigation</SheetTitle>
            {wordmark}
          </SheetHeader>
          {navigation}
        </SheetContent>
      </Sheet>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-2 md:hidden">
          <Button
            aria-label="Open navigation"
            ref={menuButton}
            aria-expanded={menuOpen}
            variant="ghost"
            size="icon-sm"
            onClick={() => setMenuOpen(true)}
          >
            <Menu className="size-4" />
          </Button>
          {wordmark}
          <Link
            href="/settings"
            aria-label="Settings"
            className="ml-auto grid size-8 place-items-center rounded-sm hover:bg-accent"
          >
            <Settings2 className="size-4" />
          </Link>
        </header>
        <main className="min-h-0 min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
