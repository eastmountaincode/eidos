import { isPortalAuthed } from '@/lib/auth';
import { hasSameOrigin } from '@/lib/request-origin';

export const dynamic = 'force-dynamic';

async function forward(request: Request) {
  if (!(await isPortalAuthed())) return Response.json({ error: 'Please sign in again.' }, { status: 401 });
  if (request.method !== 'GET' && !hasSameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 });
  const base = process.env.EIDOS_WORKER_URL;
  const token = process.env.EIDOS_API_TOKEN;
  if (!base || !token) return Response.json({ error: 'The agent connection is not configured.' }, { status: 503 });
  const url = new URL('/api/agent-chat/conversations', base);
  const before = new URL(request.url).searchParams.get('before');
  if (before !== null) url.searchParams.set('before', before);
  let body;
  if (request.method !== 'GET') {
    const parsed = await request.json().catch(() => null);
    if (!parsed || typeof parsed.id !== 'string' || parsed.id.length > 80 ||
      (parsed.title !== undefined && (typeof parsed.title !== 'string' || parsed.title.length > 80))) {
      return Response.json({ error: 'Invalid chat.' }, { status: 400 });
    }
    body = JSON.stringify({ id: parsed.id, ...(request.method === 'PATCH' ? { title: parsed.title } : {}) });
  }
  try {
    const response = await fetch(url, {
      method: request.method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body, cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    return Response.json(await response.json(), { status: response.status, headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Could not reach your chats. Please try again.' }, { status: 502 }); }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
