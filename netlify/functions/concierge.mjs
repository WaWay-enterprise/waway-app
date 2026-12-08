// WaWay concierge · Netlify Function
// Keeps the Anthropic API key on Netlify (environment variable ANTHROPIC_API_KEY, marked as secret).
// The browser sends the conversation and tool list; this forwards it to Claude and returns the reply.

const MAX_MESSAGES = 40;
const MAX_CHARS = 40000;

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  // Only answer requests coming from your own site (same address) or local testing.
  const origin = req.headers.get('origin');
  if (origin) {
    let ok = false;
    try { const o = new URL(origin), self = new URL(req.url); ok = o.host === self.host || o.hostname === 'localhost'; } catch {}
    if (!ok) return Response.json({ error: 'Origin not allowed' }, { status: 403 });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return Response.json({ error: 'ANTHROPIC_API_KEY is not set in Netlify' }, { status: 500 });

  let body;
  try { body = await req.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const { system = '', messages, tools = [] } = body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) {
    return Response.json({ error: `messages must be a non-empty array (max ${MAX_MESSAGES})` }, { status: 400 });
  }
  if (JSON.stringify(messages).length + String(system).length > MAX_CHARS) {
    return Response.json({ error: 'Conversation too long. Start a new chat.' }, { status: 413 });
  }

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 1024,
      system: String(system).slice(0, 8000),
      messages,
      tools: Array.isArray(tools) ? tools.slice(0, 10) : []
    })
  });
  const data = await r.json().catch(() => ({ error: { message: 'Bad response from Anthropic' } }));
  return Response.json(data, { status: r.status });
};

export const config = { path: '/api/concierge' };
