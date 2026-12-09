// Japanese public holidays from the official Cabinet Office list (内閣府「国民の祝日」).
// Source: https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv (Shift_JIS, CC BY compatible).
// Returns JSON: { source, fetched, holidays: [{date, ja, en}], closures: [{from, to, ja, en}] }
// Cached by the CDN for a day, so the government site is asked at most once a day.

const SRC = 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv';

const EN = {
  '元日': "New Year's Day", '成人の日': 'Coming of Age Day', '建国記念の日': 'National Foundation Day',
  '天皇誕生日': "Emperor's Birthday", '春分の日': 'Vernal Equinox Day', '昭和の日': 'Shōwa Day',
  '憲法記念日': 'Constitution Day', 'みどりの日': 'Greenery Day', 'こどもの日': "Children's Day",
  '海の日': 'Marine Day', '山の日': 'Mountain Day', '敬老の日': 'Respect for the Aged Day',
  '秋分の日': 'Autumnal Equinox Day', 'スポーツの日': 'Sports Day', '体育の日': 'Sports Day',
  '文化の日': 'Culture Day', '勤労感謝の日': 'Labour Thanksgiving Day', '休日': 'Substitute holiday',
  '国民の休日': "Citizens' holiday"
};

const pad = n => String(n).padStart(2, '0');

// Government offices close 29 Dec – 3 Jan; banks close 31 Dec – 3 Jan.
function closures(years) {
  return years.map(y => ({
    from: `${y}-12-29`, to: `${y + 1}-01-03`,
    ja: '年末年始（官公庁は休み）',
    en: 'Year-end holidays: government offices closed (banks closed 31 Dec – 3 Jan)'
  }));
}

export default async () => {
  const year = new Date().getFullYear();
  try {
    const r = await fetch(SRC, { headers: { 'user-agent': 'WaWay holiday calendar (waway.netlify.app)' } });
    if (!r.ok) throw new Error('Cabinet Office answered ' + r.status);
    const text = new TextDecoder('shift_jis').decode(await r.arrayBuffer());
    const holidays = text.split(/\r?\n/).slice(1).map(l => l.trim()).filter(Boolean).map(l => {
      const [d, name = ''] = l.split(',');
      const [y, m, day] = d.split('/').map(Number);
      return { date: `${y}-${pad(m)}-${pad(day)}`, ja: name, en: EN[name] || name };
    }).filter(h => +h.date.slice(0, 4) >= year - 1);
    if (!holidays.length) throw new Error('Empty holiday list');
    return Response.json(
      { source: 'Cabinet Office of Japan (内閣府)', url: SRC, fetched: new Date().toISOString(), holidays, closures: closures([year - 1, year, year + 1]) },
      { headers: { 'cache-control': 'public, max-age=3600', 'netlify-cdn-cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' } }
    );
  } catch (e) {
    // The app falls back to its built-in copy of the list when this fails.
    return Response.json({ error: String(e.message || e) }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
};

export const config = { path: '/api/holidays' };
