import { ChatWorkspace } from "@/components/v2/ChatWorkspace";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const { chat } = await searchParams;
  const conversationId = typeof chat === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(chat) ? chat : 'main';
  return <ChatWorkspace conversationId={conversationId} />;
}
