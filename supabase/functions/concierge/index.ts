// WaWay concierge · Supabase Edge Function
// Keeps the Anthropic API key on the server. The browser sends the conversation and tool list;
// this function forwards it to Claude and returns Claude's reply. Tools run in the browser.
//
// Deploy:  npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//          npx supabase functions deploy concierge

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return Response.json({ error: "ANTHROPIC_API_KEY is not set" }, { status: 500, headers: cors });

  let body: { system?: string; messages?: unknown[]; tools?: unknown[] };
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400, headers: cors }); }
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 60) {
    return Response.json({ error: "messages must be a non-empty array (max 60)" }, { status: 400, headers: cors });
  }

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5",
      max_tokens: 1024,
      system: body.system ?? "",
      messages: body.messages,
      tools: body.tools ?? [],
    }),
  });
  const data = await r.json();
  return Response.json(data, { status: r.status, headers: cors });
});
