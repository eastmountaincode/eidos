const fields = 'seq, id, title, created_at, updated_at';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handleChatConversations(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/agent-chat/conversations') return null;
  if (request.method === 'GET') {
    const before = url.searchParams.get('before');
    if (before !== null && !/^\d{1,15}$/.test(before)) return json({ error: 'Invalid chat cursor.' }, 400);
    const rows = await env.DB.prepare(`SELECT ${fields} FROM agent_chat_conversations
      WHERE seq < ? ORDER BY seq DESC LIMIT 51`).bind(before === null ? Number.MAX_SAFE_INTEGER : Number(before)).all();
    return json({ conversations: rows.results.slice(0, 50), has_more: rows.results.length > 50 });
  }
  if (!['POST', 'PATCH'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== 'string' || !/^(main|chat-[a-f0-9-]{36})$/.test(id)) return json({ error: 'Invalid chat.' }, 400);
  if (request.method === 'POST') {
    // Client-generated IDs make creating a chat safe to repeat after a lost response.
    await env.DB.prepare('INSERT OR IGNORE INTO agent_chat_conversations (id) VALUES (?)').bind(id).run();
  } else {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 80) {
      return json({ error: 'Use a chat name of 1–80 characters.' }, 400);
    }
    await env.DB.prepare(`UPDATE agent_chat_conversations SET title = ?, auto_title = 0,
      updated_at = datetime('now') WHERE id = ?`).bind(body.title.trim(), id).run();
  }
  const conversation = await env.DB.prepare(`SELECT ${fields} FROM agent_chat_conversations WHERE id = ?`).bind(id).first();
  return conversation ? json({ conversation }) : json({ error: 'Chat not found.' }, 404);
}
