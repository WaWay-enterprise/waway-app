// Builds config.js from the host's environment variables (Vercel or Netlify), so no keys are stored in GitHub.
// Vercel runs this on every deploy (vercel.json) and then copies the public files into public/.
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'config.js');
const onHost = !!(process.env.VERCEL || process.env.NETLIFY);
if (!onHost && fs.existsSync(out)) {
  console.log('config.js already exists on this computer; leaving it as it is.');
  process.exit(0);
}
// Real accounts (Supabase) are on in deploy previews straight away, but the public site stays in demo mode
// until SUPABASE_ON_LIVE=true is added on the host. This lets us test sign-in, Calendar and Gmail safely first.
const liveSite = process.env.VERCEL ? process.env.VERCEL_ENV === 'production' : process.env.CONTEXT === 'production';
const supabaseOn = !liveSite || process.env.SUPABASE_ON_LIVE === 'true';
const cfg = {
  supabaseUrl: supabaseOn ? (process.env.SUPABASE_URL || '') : '',
  supabaseAnonKey: supabaseOn ? (process.env.SUPABASE_ANON_KEY || '') : '',
  geoapifyKey: process.env.GEOAPIFY_KEY || '',
  googleMapsKey: process.env.GOOGLE_MAPS_KEY || '',
  useGoogleCalendar: process.env.USE_GOOGLE_CALENDAR !== 'false',
  // true when the Anthropic key exists on the host. The key itself is never written here.
  aiProxy: !!process.env.ANTHROPIC_API_KEY
};
fs.writeFileSync(out, 'window.WAWAY_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n');
const missing = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GEOAPIFY_KEY'].filter(k => !process.env[k]);
console.log('config.js written.' + (missing.length ? ' Missing (app will use demo parts): ' + missing.join(', ') : ' All main keys present.'));

// Vercel: publish only the website files (not supabase/, scripts/, api source or node_modules).
if (process.env.VERCEL) {
  const pub = path.join(__dirname, '..', 'public');
  fs.rmSync(pub, { recursive: true, force: true });
  fs.mkdirSync(pub);
  for (const f of ['index.html', 'integrations.js', 'privacy.html', 'config.js', 'assets']) {
    const from = path.join(__dirname, '..', f);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(pub, f), { recursive: true });
  }
  console.log('public/ ready for Vercel.');
}
