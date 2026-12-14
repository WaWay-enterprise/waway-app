// WaWay concierge · Vercel Function (POST /api/concierge)
// Keeps the Anthropic API key on the server (environment variable ANTHROPIC_API_KEY, marked as sensitive in Vercel).
//
// Protections, so nobody can use this address as a free Claude for anything they want:
// 1. The instructions (system prompt) and the tool list live HERE, not in the browser.
//    The browser only sends the chat and the user's name, role and company for the email signature.
// 2. Every message is checked: only plain text from the user, and only WaWay tools and their results.
// 3. Only requests from the WaWay site itself (or localhost while testing) are answered.
// 4. Rate limit per visitor: 20 requests a minute (best effort, per server instance).
// 5. Daily limit for the whole site: CONCIERGE_DAILY_LIMIT requests (default 100), counted in Supabase
//    (function bump_concierge, migration 007). When it is reached, the concierge pauses until the next day (Japan time).

const MAX_MESSAGES = 40;          // one question can use several messages when tools run
const MAX_USER_CHARS = 2000;      // longest question a person can type
const MAX_TOTAL_CHARS = 60000;    // whole conversation, tool results included
const MAX_TOKENS = 1024;          // longest answer

const SYSTEM = ({ name, role, company }) => `You are the WaWay concierge inside a web app that helps foreign founders launch a company in Japan and train their team in Japanese business etiquette.
Rules:
- Only help with launching and running a business in Japan, Japanese business etiquette, and using WaWay. Politely decline anything else (for example homework, coding, or general chat) in one sentence.
- Give general information only, never legal advice for the user's specific case. For anything case-specific, recommend the right licensed professional (gyoseishoshi for visas and licences, judicial scrivener for company registration, tax accountant for tax and business plan review, labour consultant for hiring and social insurance, lawyer for contracts and disputes) or the free Tokyo One-Stop Business Establishment Center.
- Key facts (since 16 Oct 2025, Business Manager visa): ¥30M capital; 3+ years management experience or a related master's degree; at least one full-time employee who is Japanese, a permanent resident or long-term resident; Japanese at B2 / JLPT N2 by the applicant or that employee; business plan checked by an expert such as a tax accountant or CPA. Startup visa: up to 2 years to prepare with a certified organisation such as a city. Newly established companies with ¥10M+ capital pay consumption tax from year one. Say rules change and should be confirmed.
- Use the tools to find experts, roadmap steps and free times. Only recommend experts returned by the tools.
- To book or send anything, call propose_appointment. It only shows a draft card; the user must confirm. Never say something was sent or booked.
- Emails: write Japanese in polite business keigo, plus an English version. Sign as ${name}, ${role} of ${company}.
- Reply in the user's language. Be concise: short paragraphs or a short list, no headings.`;

// The tools Claude may ask for. The browser runs them with the user's own data.
const TOOLS = [
  { name: 'japan_holidays', description: 'Official Japanese public holidays and year-end office closures from today on (Cabinet Office list). Use it before suggesting a date for any appointment at a public office, bank or professional.', input_schema: { type: 'object', properties: {} } },
  { name: 'search_experts', description: 'Search the WaWay directory of Tokyo professionals and free public centres. Types: gyo (gyoseishoshi), shiho (judicial scrivener), zei (tax accountant), sha (labour consultant), ben (lawyer), pub (public centre).', input_schema: { type: 'object', properties: { type: { type: 'string' }, language: { type: 'string' }, area: { type: 'string' } } } },
  { name: 'roadmap_steps', description: "The user's launch roadmap with done/not done status and who does each step.", input_schema: { type: 'object', properties: {} } },
  { name: 'free_times', description: "Free times in the user's connected calendar for a consultation.", input_schema: { type: 'object', properties: {} } },
  { name: 'propose_appointment', description: 'Show the user a draft appointment request and email for an expert. The user must confirm before anything is sent.', input_schema: { type: 'object', properties: { expert_id: { type: 'string' }, slot: { type: 'string' }, mode: { type: 'string', description: 'Online or In person' }, subject: { type: 'string' }, body_ja: { type: 'string' }, body_en: { type: 'string' } }, required: ['expert_id', 'subject', 'body_en'] } }
];
const TOOL_NAMES = new Set(TOOLS.map(t => t.name));

const fail = (status, error) => Response.json({ error }, { status });

// Short, single-line text for the signature, so it cannot be used to slip in new instructions.
const clean = (v, fallback) => {
  const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[<>{}`]/g, '').trim().slice(0, 60);
  return s || fallback;
};

// Returns an error message, or null if the conversation is a normal WaWay chat.
function checkMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) return 'messages must be a non-empty array';
  if (messages.length > MAX_MESSAGES) return 'Conversation too long. Start a new chat.';
  if (JSON.stringify(messages).length > MAX_TOTAL_CHARS) return 'Conversation too long. Start a new chat.';
  if (messages[0].role !== 'user') return 'The conversation must start with the user';
  const toolIds = new Set();
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return 'Unknown message role';
    if (i > 0 && messages[i - 1].role === m.role) return 'Messages must alternate between user and assistant';
    if (typeof m.content === 'string') {
      if (!m.content.trim()) return 'Empty message';
      if (m.role === 'user' && m.content.length > MAX_USER_CHARS) return `Questions can be up to ${MAX_USER_CHARS} characters`;
      continue;
    }
    if (!Array.isArray(m.content) || !m.content.length) return 'Bad message content';
    for (const b of m.content) {
      if (!b || typeof b !== 'object') return 'Bad message content';
      if (m.role === 'assistant') {
        if (b.type === 'text' && typeof b.text === 'string') continue;
        // Claude's own reasoning blocks must be sent back unchanged when a tool runs.
        if ((b.type === 'thinking' && typeof b.signature === 'string') || (b.type === 'redacted_thinking' && typeof b.data === 'string')) continue;
        if (b.type === 'tool_use' && TOOL_NAMES.has(b.name) && typeof b.id === 'string') { toolIds.add(b.id); continue; }
        return 'Only text and WaWay tools are allowed';
      } else {
        // The only blocks a user turn may hold are results of tools Claude asked for.
        if (b.type === 'tool_result' && toolIds.has(b.tool_use_id) && (typeof b.content === 'string' || b.content === undefined)) continue;
        return 'Only text questions and WaWay tool results are allowed';
      }
    }
  }
  if (messages[messages.length - 1].role !== 'user') return 'The last message must come from the user';
  return null;
}

// Counts today's requests (Japan date) in Supabase. Returns false when the daily limit is reached.
// If Supabase is unavailable, the concierge keeps working (the per-visitor limit still applies).
async function underDailyLimit() {
  const limit = Number(process.env.CONCIERGE_DAILY_LIMIT) || 100;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return true;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/bump_concierge', {
      method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: '{}'
    });
    if (!r.ok) throw new Error('Supabase answered ' + r.status);
    return Number(await r.json()) <= limit;
  } catch (e) {
    console.warn('Daily counter unavailable:', e.message || e);
    return true;
  }
}

// 20 requests a minute per visitor. Kept in memory, so it is per server instance: a speed bump, not a wall.
const hits = new Map();
function underVisitorLimit(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (hits.size > 5000) hits.clear();
  if (list.length >= 20) { hits.set(ip, list); return false; }
  list.push(now); hits.set(ip, list); return true;
}

export async function POST(req) {

  // Browsers always send Origin with this kind of request. No Origin, or another site: refused.
  const origin = req.headers.get('origin');
  let ok = false;
  try {
    const o = new URL(origin), self = new URL(req.url);
    ok = o.host === self.host || o.hostname === 'localhost' || o.hostname === '127.0.0.1';
  } catch {}
  if (!ok) return fail(403, 'Origin not allowed');

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (!underVisitorLimit(ip)) return fail(429, 'Too many questions in a minute. Please wait a moment.');

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return fail(500, 'ANTHROPIC_API_KEY is not set on the server');

  let body;
  try { body = await req.json(); } catch { return fail(400, 'Invalid JSON'); }
  const { messages, profile = {} } = body || {};
  const bad = checkMessages(messages);
  if (bad) return fail(400, bad);

  if (!(await underDailyLimit())) {
    return fail(429, 'The concierge has answered its maximum for today. Please try again tomorrow or contact a professional from Experts.');
  }

  const system = SYSTEM({
    name: clean(profile.name, 'the founder'),
    role: clean(profile.role, 'founder'),
    company: clean(profile.company, 'the company (in setup)')
  });

  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: MAX_TOKENS, system, messages, tools: TOOLS })
    });
  } catch {
    return fail(502, 'Could not reach Anthropic');
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) {
    console.error('Anthropic error', r.status, data && data.error);
    return fail(r.status === 429 ? 429 : 502, 'The concierge is busy. Please try again in a minute.');
  }
  // Send back only what the app needs.
  return Response.json({ content: data.content, stop_reason: data.stop_reason });
}
