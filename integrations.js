/* WaWay · integrations
   Connects the app to Supabase (login, database, documents), Google Calendar, Google Maps and the Claude concierge.
   If config.js is missing or empty, WA.on is false and the app runs in demo mode with sample data. */
(function () {
  const C = window.WAWAY_CONFIG || {};
  const on = !!(C.supabaseUrl && C.supabaseAnonKey && window.supabase && window.supabase.createClient);
  const sb = on ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey) : null;
  const TZ = 'Asia/Tokyo';
  const TOK = 'waway_google_token';
  const WA = { on, maps: !!(C.geoapifyKey || C.googleMapsKey), geo: !!C.geoapifyKey, ai: !!C.aiProxy, sb, user: null, companyId: null };
  window.WA = WA;

  const store = {
    get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del: k => { try { sessionStorage.removeItem(k); } catch (e) {} }
  };
  const saveToken = s => { if (s && s.provider_token) store.set(TOK, s.provider_token); };
  WA.googleToken = () => store.get(TOK);
  const must = r => { if (r.error) throw r.error; return r.data; };

  /* ---------- Auth ---------- */
  WA.init = async () => {
    if (!on) return null;
    sb.auth.onAuthStateChange((_e, s) => saveToken(s));
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    saveToken(session);
    WA.user = session.user;
    await sb.rpc('claim_membership');
    return WA.profile();
  };
  WA.profile = async () => {
    const uid = WA.user.id;
    const own = must(await sb.from('companies').select('*').eq('owner', uid).order('created_at', { ascending: false }).limit(1).maybeSingle());
    if (own) { WA.companyId = own.id; return { kind: 'owner', company: own }; }
    const mem = must(await sb.from('members').select('*, companies(*)').eq('user_id', uid).limit(1).maybeSingle());
    if (mem) { WA.companyId = mem.company_id; return { kind: mem.role === 'lead' ? 'lead' : 'member', member: mem, company: mem.companies }; }
    return { kind: 'new' };
  };
  WA.signInGoogle = intent => {
    try { localStorage.setItem('waway_intent', JSON.stringify(intent || {})); } catch (e) {}
    const scopes = C.useGoogleCalendar === false ? undefined :
      'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.send';
    return sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, scopes, queryParams: { prompt: 'consent' } } });
  };
  WA.intent = () => { try { const v = JSON.parse(localStorage.getItem('waway_intent') || '{}'); localStorage.removeItem('waway_intent'); return v; } catch (e) { return {}; } };
  WA.signInEmail = async (email, password) => {
    const d = must(await sb.auth.signInWithPassword({ email, password }));
    WA.user = d.user; await sb.rpc('claim_membership'); return WA.profile();
  };
  WA.signUpEmail = async (email, password, name) => {
    const d = must(await sb.auth.signUp({ email, password, options: { data: { full_name: name } } }));
    if (!d.session) throw new Error('Check your inbox to confirm your email, then log in. (Tip: turn off "Confirm email" in Supabase while testing.)');
    WA.user = d.user; return d;
  };
  WA.joinEmail = async (email, password) => {
    await WA.signUpEmail(email, password, '');
    await sb.rpc('claim_membership'); return WA.profile();
  };
  WA.signOut = async () => { store.del(TOK); if (on) await sb.auth.signOut(); WA.user = null; WA.companyId = null; };

  /* ---------- Company and team ---------- */
  WA.saveCompany = async (co, invites, me) => {
    const row = { name: co.name, form: co.form, stage: co.stage, industry: co.industry, area: co.area, size: co.size, departments: co.depts, goals: co.goals, biz: co.biz || null, launch_done: co.launch_done || {} };
    // A retried sign-up reuses the company it already made instead of creating another one
    const prev = must(await sb.from('companies').select('id').eq('owner', WA.user.id).order('created_at', { ascending: false }).limit(1));
    const c = prev && prev.length
      ? must(await sb.from('companies').update(row).eq('id', prev[0].id).select().single())
      : must(await sb.from('companies').insert(row).select().single());
    WA.companyId = c.id;
    const rows = [{ company_id: c.id, user_id: WA.user.id, name: me.name, email: me.email.toLowerCase(), department: null, role: 'manager', status: 'active' }]
      .concat(invites.map(v => ({ company_id: c.id, user_id: null, name: v.n.trim(), email: v.e.trim().toLowerCase(), department: v.d, role: v.r === 'Department lead' ? 'lead' : 'member', status: 'invited' })));
    // Manager row is refreshed; invites already saved (or already joined) are left as they are
    must(await sb.from('members').upsert(rows.slice(0, 1), { onConflict: 'company_id,email' }));
    if (rows.length > 1) must(await sb.from('members').upsert(rows.slice(1), { onConflict: 'company_id,email', ignoreDuplicates: true }));
    return c;
  };
  WA.updateCompany = async patch => must(await sb.from('companies').update(patch).eq('id', WA.companyId));
  WA.updateMember = async (id, patch) => must(await sb.from('members').update(patch).eq('id', id));
  WA.addMember = async m => must(await sb.from('members').insert({ company_id: WA.companyId, name: m.n, email: m.e.toLowerCase(), department: m.d, role: m.role || 'member' }).select().single());
  WA.loadTeam = async (dept) => {
    let q = sb.from('members').select('*').eq('company_id', WA.companyId).neq('role', 'manager');
    if (dept) q = q.eq('department', dept);
    const members = must(await q);
    const ids = members.filter(m => m.user_id).map(m => m.user_id);
    let progress = [];
    if (ids.length) {
      const r = await sb.from('progress').select('user_id, lesson_id, completed_at, score').in('user_id', ids);
      progress = r.error ? must(await sb.from('progress').select('user_id, lesson_id, completed_at').in('user_id', ids)) : r.data;
    }
    const onboarding = ids.length ? must(await sb.from('onboarding').select('user_id, answers').in('user_id', ids)) : [];
    return { members, progress, onboarding };
  };
  WA.loadRequired = async () => {
    const rows = must(await sb.from('required_lessons').select('department, lesson_id').eq('company_id', WA.companyId));
    if (!rows.length) return null;
    const out = {}; rows.forEach(r => { (out[r.department] = out[r.department] || []).push(r.lesson_id); }); return out;
  };
  WA.saveRequired = async req => {
    must(await sb.from('required_lessons').delete().eq('company_id', WA.companyId));
    const rows = []; Object.entries(req).forEach(([d, set]) => [...set].forEach(id => rows.push({ company_id: WA.companyId, department: d, lesson_id: id })));
    if (rows.length) must(await sb.from('required_lessons').insert(rows));
  };

  /* ---------- Progress and onboarding ---------- */
  WA.loadProgress = async () => must(await sb.from('progress').select('lesson_id').eq('user_id', WA.user.id)).map(r => r.lesson_id);
  // Lesson-check scores (column added in migration 008). If the column is missing, scores stay on this device only.
  WA.loadScores = async () => {
    const r = await sb.from('progress').select('lesson_id, score').eq('user_id', WA.user.id);
    if (r.error) return {};
    const out = {}; r.data.forEach(x => { if (x.score != null) out[x.lesson_id] = x.score; }); return out;
  };
  WA.saveProgress = async (id, score) => {
    const row = { user_id: WA.user.id, lesson_id: id };
    if (score != null) {
      const r = await sb.from('progress').upsert({ ...row, score });
      if (!r.error) return r.data;
      if (!/score/i.test(r.error.message || '')) throw new Error(r.error.message);
    }
    return must(await sb.from('progress').upsert(row));
  };
  WA.hasOnboarding = async () => !!must(await sb.from('onboarding').select('user_id').eq('user_id', WA.user.id).maybeSingle());
  WA.saveOnboarding = async answers => must(await sb.from('onboarding').upsert({ user_id: WA.user.id, answers, updated_at: new Date().toISOString() }));

  /* ---------- Documents ---------- */
  const day = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: TZ });
  WA.listDocs = async () => {
    const rows = must(await sb.from('documents').select('*').eq('owner', WA.user.id));
    const out = {}; rows.forEach(r => out[r.doc_type] = { name: r.file_name, date: day(r.uploaded_at), path: r.file_path }); return out;
  };
  WA.uploadDoc = async (type, file) => {
    if (file.size > 20 * 1024 * 1024) throw new Error('Files must be under 20 MB');
    const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
    const path = `${WA.user.id}/${type}-${Date.now()}-${safe}`;
    must(await sb.storage.from('documents').upload(path, file, { upsert: false, contentType: file.type || undefined }));
    const old = must(await sb.from('documents').select('file_path').eq('owner', WA.user.id).eq('doc_type', type).limit(1).maybeSingle());
    must(await sb.from('documents').upsert({ owner: WA.user.id, doc_type: type, file_path: path, file_name: file.name, uploaded_at: new Date().toISOString() }, { onConflict: 'owner,doc_type' }));
    if (old && old.file_path) await sb.storage.from('documents').remove([old.file_path]);
    return { name: file.name, date: day(new Date().toISOString()), path };
  };
  WA.deleteDoc = async type => {
    const row = must(await sb.from('documents').select('file_path').eq('owner', WA.user.id).eq('doc_type', type).limit(1).maybeSingle());
    if (row) await sb.storage.from('documents').remove([row.file_path]);
    must(await sb.from('documents').delete().eq('owner', WA.user.id).eq('doc_type', type));
  };
  WA.docUrl = async path => must(await sb.storage.from('documents').createSignedUrl(path, 120)).signedUrl;

  /* ---------- Google Calendar ---------- */
  async function gfetch(url, opts = {}) {
    const t = WA.googleToken();
    if (!t) throw new Error('Connect Google Calendar first (sign in with Google).');
    const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' } });
    if (r.status === 401) { store.del(TOK); throw new Error('Your Google session expired. Sign in with Google again.'); }
    if (r.status === 403) throw new Error('WaWay does not have permission for this yet. Sign out and sign in with Google again, and allow Calendar and sending email.');
    if (!r.ok) throw new Error((url.includes('gmail') ? 'Gmail' : 'Google Calendar') + ' error ' + r.status);
    return r.status === 204 ? null : r.json();
  }
  const hourJST = d => Number(new Intl.DateTimeFormat('en-US', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(d));
  const dowJST = d => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: TZ }).format(d);
  const dayKey = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
  WA.label = d => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(d).replace(',', '').replace(/ (\d\d:\d\d)$/, ' · $1');
  WA.freeSlots = async (n = 4) => {
    const start = new Date(Date.now() + 20 * 3600e3); start.setUTCMinutes(0, 0, 0);
    const end = new Date(Date.now() + 10 * 24 * 3600e3);
    const fb = await gfetch('https://www.googleapis.com/calendar/v3/freeBusy', { method: 'POST', body: JSON.stringify({ timeMin: start.toISOString(), timeMax: end.toISOString(), timeZone: TZ, items: [{ id: 'primary' }] }) });
    const busy = ((fb.calendars && fb.calendars.primary && fb.calendars.primary.busy) || []).map(b => [new Date(b.start), new Date(b.end)]);
    const out = [], perDay = {};
    for (let t = new Date(start); t < end && out.length < n; t = new Date(t.getTime() + 3600e3)) {
      const h = hourJST(t), w = dowJST(t), k = dayKey(t);
      if (w === 'Sat' || w === 'Sun' || h < 10 || h > 16 || (perDay[k] || 0) >= 1) continue;
      const e = new Date(t.getTime() + 3600e3);
      if (busy.some(([a, b]) => a < e && b > t)) continue;
      perDay[k] = (perDay[k] || 0) + 1; out.push({ iso: t.toISOString(), label: WA.label(t) });
    }
    return out;
  };
  WA.upcoming = async (n = 3) => {
    const q = new URLSearchParams({ timeMin: new Date().toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(n) });
    const r = await gfetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?' + q);
    return (r.items || []).map(ev => { const s = ev.start.dateTime || ev.start.date; return [WA.label(new Date(s)), ev.summary || '(no title)', ev.location || '']; });
  };
  WA.createEvent = async ({ summary, description, startISO, minutes = 60, attendees = [], location = '' }) => {
    const end = new Date(new Date(startISO).getTime() + minutes * 60e3).toISOString();
    return gfetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all', { method: 'POST', body: JSON.stringify({ summary, description, location, start: { dateTime: startISO, timeZone: TZ }, end: { dateTime: end, timeZone: TZ }, attendees: attendees.filter(Boolean).map(email => ({ email })) }) });
  };
  WA.saveBooking = async b => must(await sb.from('bookings').insert(b));

  /* ---------- Gmail: send only (scope gmail.send — WaWay can never read the mailbox) ----------
     The app always shows the full email first; nothing is sent until the user presses Send. */
  const oneLine = v => String(v || '').replace(/[\r\n]+/g, ' ').trim();
  const b64utf8 = v => btoa(unescape(encodeURIComponent(v)));
  WA.sendGmail = async ({ to, subject, body }) => {
    const addr = oneLine(to);
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(addr)) throw new Error('Enter one valid email address.');
    const mime = [
      'To: ' + addr,
      'Subject: =?UTF-8?B?' + b64utf8(oneLine(subject)) + '?=',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      b64utf8(String(body || '')).replace(/.{76}/g, '$&\r\n')
    ].join('\r\n');
    const raw = btoa(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return gfetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw }) });
  };

  /* ---------- Google Maps ---------- */
  // Approximate coordinates. Public centres: ARK Mori Building (Akasaka) and Shibuya Dogenzaka. Sample firms: area centres.
  WA.LATLNG = {
    e1: { lat: 35.6909, lng: 139.7003 }, e2: { lat: 35.6628, lng: 139.7314 }, e3: { lat: 35.6940, lng: 139.7700 },
    e4: { lat: 35.6467, lng: 139.7101 }, e5: { lat: 35.6595, lng: 139.7005 }, e6: { lat: 35.6812, lng: 139.7671 },
    p1: { lat: 35.6674, lng: 139.7397 }, p2: { lat: 35.6577, lng: 139.6977 }, p3: { lat: 35.6672, lng: 139.7402 }
  };
  let mapsP = null;
  WA.loadMaps = () => mapsP || (mapsP = new Promise((res, rej) => {
    if (window.google && window.google.maps) return res();
    window.__wawayMaps = () => res();
    const s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(C.googleMapsKey) + '&v=weekly&callback=__wawayMaps';
    s.async = true; s.onerror = () => { mapsP = null; rej(new Error('Google Maps could not load. Check the API key.')); };
    document.head.appendChild(s);
  }));
  /* Geoapify (Leaflet + Geoapify tiles). Used first when a Geoapify key is set. */
  let leafP = null;
  const loadLeaflet = () => leafP || (leafP = new Promise((res, rej) => {
    if (window.L) return res();
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
    s.onload = () => res(); s.onerror = () => { leafP = null; rej(new Error('The map library could not load.')); }; document.head.appendChild(s);
  }));
  let leafMap = null;
  WA.mountGeoapify = async (el, list, selId, onPick) => {
    await loadLeaflet();
    if (!el.isConnected) return;
    if (leafMap) { try { leafMap.remove(); } catch (e) {} leafMap = null; }
    const L = window.L, key = encodeURIComponent(C.geoapifyKey);
    const map = L.map(el, { scrollWheelZoom: false, zoomControl: true }).setView([35.675, 139.735], 12);
    const retina = window.devicePixelRatio > 1 ? '@2x' : '';
    L.tileLayer(`https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}${retina}.png?apiKey=${key}`, { maxZoom: 20,
      attribution: 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a> | © <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
    const pts = [];
    list.forEach(e => {
      const p = WA.LATLNG[e.id]; if (!p) return;
      const sel = e.id === selId;
      const m = L.circleMarker([p.lat, p.lng], { radius: sel ? 12 : 9, color: sel ? '#C8432B' : '#FFFFFF', weight: sel ? 4 : 2, fillColor: e.t === 'pub' ? '#4F7A3A' : '#1B2640', fillOpacity: 1 }).addTo(map);
      m.bindTooltip(e.n, { direction: 'top', offset: [0, -8] }); m.on('click', () => onPick(e.id)); pts.push([p.lat, p.lng]);
    });
    if (WA.me) L.circleMarker([WA.me.lat, WA.me.lng], { radius: 7, color: '#FFFFFF', weight: 2, fillColor: '#C8432B', fillOpacity: 1 }).addTo(map).bindTooltip('You are here');
    if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40] }); else if (pts.length === 1) map.setView(pts[0], 15);
    leafMap = map;
  };
  /* Geoapify geocoding: turn an address into coordinates (for new experts or offices). */
  WA.geocode = async text => {
    if (!C.geoapifyKey) throw new Error('Add a Geoapify key to use address search.');
    const r = await fetch('https://api.geoapify.com/v1/geocode/search?' + new URLSearchParams({ text, filter: 'countrycode:jp', limit: '1', format: 'json', apiKey: C.geoapifyKey }));
    if (!r.ok) throw new Error('Geoapify error ' + r.status);
    const j = await r.json(); const f = (j.results || [])[0];
    return f ? { lat: f.lat, lng: f.lon, label: f.formatted } : null;
  };
  /* Distance from the person to each expert (no API needed). */
  WA.locateMe = () => new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { WA.me = { lat: p.coords.latitude, lng: p.coords.longitude }; res(WA.me); }, () => rej(new Error('Location was not allowed.')), { timeout: 15000 }) : rej(new Error('Location is not available on this device.')));
  WA.km = id => { const p = WA.LATLNG[id], m = WA.me; if (!p || !m) return null; const R = 6371, r = x => x * Math.PI / 180, dLa = r(p.lat - m.lat), dLo = r(p.lng - m.lng); const a = Math.sin(dLa / 2) ** 2 + Math.cos(r(m.lat)) * Math.cos(r(p.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); };

  WA.mountMap = async (el, list, selId, onPick) => {
    if (C.geoapifyKey) return WA.mountGeoapify(el, list, selId, onPick);
    await WA.loadMaps();
    if (!el.isConnected) return;
    const g = window.google.maps;
    const map = new g.Map(el, { center: { lat: 35.675, lng: 139.735 }, zoom: 12, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false });
    const bounds = new g.LatLngBounds(); let n = 0;
    list.forEach(e => {
      const p = WA.LATLNG[e.id]; if (!p) return;
      const sel = e.id === selId;
      const m = new g.Marker({ position: p, map, title: e.n, label: { text: e.t === 'pub' ? '公' : '専', color: '#ffffff', fontSize: '12px', fontWeight: '700' },
        icon: { path: g.SymbolPath.CIRCLE, scale: sel ? 15 : 12, fillColor: e.t === 'pub' ? '#4F7A3A' : '#1B2640', fillOpacity: 1, strokeColor: sel ? '#C8432B' : '#ffffff', strokeWeight: sel ? 3 : 2 } });
      m.addListener('click', () => onPick(e.id)); bounds.extend(p); n++;
    });
    if (n > 1) map.fitBounds(bounds, 48); else if (n === 1) { map.setCenter(bounds.getCenter()); map.setZoom(15); }
  };
  WA.directionsUrl = id => { const p = WA.LATLNG[id]; return p ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=transit` : null; };

  /* ---------- Claude concierge (through the server function at /api/concierge) ----------
     The instructions and the tool list live on the server (api/concierge.mjs).
     The browser sends the chat plus name, role and company for the email signature,
     and runs the tools Claude asks for with the user's own data. */
  WA.concierge = async ({ profile, history, tools, onText }) => {
    // The server needs user and assistant turns to alternate: join any back-to-back turns.
    const msgs = [];
    for (const m of history) {
      const last = msgs[msgs.length - 1];
      if (last && last.role === m.role) last.content += '\n\n' + m.content;
      else msgs.push({ role: m.role, content: m.content });
    }
    // Long chats: keep only the most recent turns, so the server's size limits are never hit.
    while (msgs.length > 1 && (msgs.length > 20 || JSON.stringify(msgs).length > 30000 || msgs[0].role !== 'user')) msgs.shift();
    msgs.forEach(m => { if (m.role === 'user' && m.content.length > 2000) m.content = m.content.slice(-2000); });
    for (let i = 0; i < 6; i++) {
      const r = await fetch('/api/concierge', { signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile, messages: msgs }) });
      const data = await r.json().catch(() => ({ error: r.status === 429 ? 'Too many questions. Please wait a minute and try again.' : 'The concierge is not reachable (' + r.status + ')' }));
      if (data && data.error) throw new Error(data.error.message || data.error);
      const content = data.content || [];
      msgs.push({ role: 'assistant', content });
      const text = content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      if (text && onText) onText(text);
      const uses = content.filter(b => b.type === 'tool_use');
      if (data.stop_reason !== 'tool_use' || !uses.length) return text;
      const results = [];
      for (const u of uses) {
        const tool = tools.find(t => t.name === u.name);
        let out, isErr = false;
        try { out = tool ? await tool.execute(u.input || {}) : 'Unknown tool'; } catch (e) { out = String(e.message || e); isErr = true; }
        results.push({ type: 'tool_result', tool_use_id: u.id, content: typeof out === 'string' ? out : JSON.stringify(out), is_error: isErr });
      }
      msgs.push({ role: 'user', content: results });
    }
    return 'Sorry, I could not finish that. Please try again.';
  };

  // Business simulation: one turn of the role-play (mode "sim") or the feedback at the end (mode "simfb").
  WA.sim = async ({ profile, sim, messages, mode = 'sim' }) => {
    const r = await fetch('/api/concierge', { signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode, profile, sim, messages }) });
    const data = await r.json().catch(() => ({ error: r.status === 429 ? 'Too many replies in a minute. Please wait a moment.' : 'The simulation is not reachable (' + r.status + ')' }));
    if (data && data.error) throw new Error(data.error.message || data.error);
    return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  };

  /* ---------- Real device permissions ---------- */
  WA.askPermission = async kind => {
    try {
      if (kind === 'loc') return await new Promise(r => navigator.geolocation ? navigator.geolocation.getCurrentPosition(() => r(true), () => r(false), { timeout: 15000 }) : r(false));
      if (kind === 'mic') { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); return true; }
      if (kind === 'notif') return window.Notification ? (await Notification.requestPermission()) === 'granted' : false;
    } catch (e) { return false; }
    return false;
  };
  WA.watchNear = (target, radiusM, cb) => {
    if (!navigator.geolocation || !target) return null;
    const R = 6371e3, rad = x => x * Math.PI / 180;
    return navigator.geolocation.watchPosition(p => {
      const dLat = rad(target.lat - p.coords.latitude), dLng = rad(target.lng - p.coords.longitude);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p.coords.latitude)) * Math.cos(rad(target.lat)) * Math.sin(dLng / 2) ** 2;
      if (2 * R * Math.asin(Math.sqrt(a)) <= radiusM) cb();
    }, () => {}, { enableHighAccuracy: false, maximumAge: 60000 });
  };
})();
