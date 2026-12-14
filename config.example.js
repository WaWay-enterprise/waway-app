// WaWay configuration
// On Vercel you do NOT need this file: config.js is generated from Environment variables (see GUIA.md).
// On your computer: 1. Copy this file and name the copy config.js
// 2. Fill in your own values (see GUIA.md)
// These values are safe in the browser: Supabase protects data with row level security,
// and the Google Maps key must be restricted to your website in Google Cloud.
// NEVER put your Anthropic (Claude) key here. It goes in Vercel as the sensitive variable ANTHROPIC_API_KEY.

window.WAWAY_CONFIG = {
  supabaseUrl: "",        // e.g. https://abcdefgh.supabase.co
  supabaseAnonKey: "",    // Supabase → Project Settings → API → anon public key
  geoapifyKey: "",        // myprojects.geoapify.com → your project → API key (maps, used first)
  googleMapsKey: "",      // optional: Google Maps instead of Geoapify
  useGoogleCalendar: true // asks for Calendar permission when people sign in with Google
};
