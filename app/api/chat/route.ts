import { isPortalAuthed } from '@/lib/auth';
import { hasSameOrigin } from '@/lib/request-origin';

export const dynamic = 'force-dynamic';

async function forward(request: Request) {
  if (!(await isPortalAuthed())) return Response.json({ error: 'Please sign in again.' }, { status: 401 });
  if (request.method === 'POST' && !hasSameOrigin(request)) {
    return Response.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const base = process.env.EIDOS_WORKER_URL;
  const token = process.env.EIDOS_API_TOKEN;
  if (!base || !token) return Response.json({ error: 'The agent connection is not configured.' }, { status: 503 });
  const url = new URL('/api/agent-chat', base);
  const incoming = new URL(request.url);
  const parsed = request.method === 'POST' ? await request.json().catch(() => null) : null;
  // The authenticated browser selects a conversation, never a runner/session ID.
  // A server-only override is retained for isolated integration checks.
  const conversation = process.env.EIDOS_CHAT_CONVERSATION || (request.method === 'POST' ? parsed?.conversation : incoming.searchParams.get('conversation')) || 'main';
  if (typeof conversation !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(conversation)) return Response.json({ error: 'Invalid chat.' }, { status: 400 });
  url.searchParams.set('conversation', conversation);
  for (const key of ['before', 'after']) {
    const value = incoming.searchParams.get(key);
    if (value !== null) url.searchParams.set(key, value);
  }
  let body;
  if (request.method === 'POST') {
    if (!parsed || typeof parsed.prompt !== 'string' || parsed.prompt.length > 20000) {
      return Response.json({ error: 'Please enter a message of at most 20,000 characters.' }, { status: 400 });
    }
    body = JSON.stringify({ id: parsed.id, prompt: parsed.prompt, settings: parsed.settings, attachments: parsed.attachments, retry: parsed.retry === true, conversation });
  }
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body, cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Invalid agent response');
    return new Response(await response.text(), {
      status: response.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: 'Could not reach Eidos. Please try again.' }, { status: 502 });
  }
}

export const GET = forward;
export const POST = forward;
