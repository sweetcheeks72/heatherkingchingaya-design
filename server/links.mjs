// What the links page (/links) shows: the newest Substack posts, and the shopping links kept in a Google Sheet.
// Both are read here, not in the visitor's browser, and kept for five minutes.
export const FEED = 'https://kingchingayadesign.substack.com/feed';
// The long code in the sheet's address, between /d/ and /edit. The sheet must be shared as "Anyone with the link: Viewer".
// First row: Group, Name, Link, Photo, Note, Show. Without a sheet or items the page has no shopping section.
export const SHEET = '1-WequIyCmxtjX_PEOtPBzUKTDZf1O2cpiVhQ6tYbGok';

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (text = '', max = 200) => text.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/<[^>]*>/g, '')
  .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : '') : entities[name?.toLowerCase()] ?? all;
  }).replace(/\s+/g, ' ').trim().slice(0, max);

// Only ordinary web addresses are ever passed on; a missing https:// is added.
export function webAddress(text = '') {
  const value = text.trim(); if (!value) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    return ['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.') && !url.username ? url.href : '';
  } catch { return ''; }
}

export function readPosts(xml, limit = 1) {
  const posts = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const head = item.replace(/<content:encoded>[\s\S]*?<\/content:encoded>/g, '');
    const field = (name) => plain(head.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]);
    const link = webAddress(field('link')), title = field('title');
    if (link && title) posts.push({ title, text: field('description'), link });
    if (posts.length === limit) break;
  }
  return posts;
}

export function readRows(csv) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) { if (c !== '"') cell += c; else if (csv[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}

export function readShop(csv, limit = 60) {
  const [first, ...rows] = readRows(csv.replace(/^\uFEFF/, ''));
  const names = first.map((name) => name.trim().toLowerCase());
  if (!names.includes('name') || !names.includes('link')) throw new Error('The sheet needs the columns Name and Link.');
  const items = [];
  for (const row of rows) {
    const cell = (name) => row[names.indexOf(name)] ?? '';
    const name = plain(cell('name'), 90), link = webAddress(cell('link'));
    if (!name || !link || /^(no|n|false|hide)$/i.test(cell('show').trim())) continue;
    const photo = webAddress(cell('photo'));
    items.push({ group: plain(cell('group'), 40), name, link, photo: photo.startsWith('https:') ? photo : '', note: plain(cell('note'), 140) });
    if (items.length === limit) break;
  }
  return items;
}

export function linksHandler({ fetch = globalThis.fetch, sheet = SHEET, log = console.error } = {}) {
  const read = async (url, use) => {
    const answer = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'kingchingaya.com links page' } });
    if (!answer.ok) throw new Error(`status ${answer.status}`);
    return use(await answer.text());
  };
  // null means "could not be read": the page then keeps what it has.
  const attempt = (name, work) => work.catch((error) => { log(`links page: ${name} not read: ${error.message}`); return null; });
  return async () => {
    const [posts, shop] = await Promise.all([
      attempt('Substack', read(FEED, readPosts)),
      sheet ? attempt('sheet', read(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet)}/export?format=csv`, readShop)) : [],
    ]);
    const whole = posts && shop;
    // An incomplete answer is not kept, so a good earlier one stays in use.
    return Response.json({ posts, shop }, { status: whole ? 200 : 503, headers: { 'cache-control': whole ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400, stale-if-error=604800' : 'no-store' } });
  };
}
