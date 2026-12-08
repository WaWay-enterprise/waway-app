// Builds config.js from Netlify environment variables, so no keys are stored in GitHub.
// Netlify runs this automatically on every deploy (see netlify.toml).
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'config.js');
if (!process.env.NETLIFY && fs.existsSync(out)) {
  console.log('config.js already exists on this computer; leaving it as it is.');
  process.exit(0);
}
const cfg = {
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  geoapifyKey: process.env.GEOAPIFY_KEY || '',
  googleMapsKey: process.env.GOOGLE_MAPS_KEY || '',
  useGoogleCalendar: process.env.USE_GOOGLE_CALENDAR !== 'false',
  // true when the Anthropic key exists in Netlify. The key itself is never written here.
  aiProxy: !!process.env.ANTHROPIC_API_KEY
};
fs.writeFileSync(out, 'window.WAWAY_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n');
const missing = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GEOAPIFY_KEY'].filter(k => !process.env[k]);
console.log('config.js written.' + (missing.length ? ' Missing (app will use demo parts): ' + missing.join(', ') : ' All main keys present.'));
