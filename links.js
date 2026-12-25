(async () => {
  'use strict';
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text) el.textContent = text; return el; };
  const outside = (link, className) => { const a = make('a', className); a.href = link; a.target = '_blank'; a.rel = 'noopener'; return a; };
  // The same page serves /instagram and /tiktok. Each marks what it sends on: Substack counts the visit under that name,
  // and an inquiry sent from there says where it came from (inquiry.js).
  const source = { instagram: 'Instagram', tiktok: 'TikTok' }[location.pathname.replace(/^\/|\/$/g, '').toLowerCase()];
  const mark = () => {
    if (source) document.querySelectorAll('a[href*="substack.com/"]').forEach((a) => {
      const url = new URL(a.href);
      url.searchParams.set('utm_source', source.toLowerCase()); url.searchParams.set('utm_medium', 'social'); url.searchParams.set('utm_campaign', 'links'); a.href = url.href;
    });
  };
  mark();
  if (source) {
    document.querySelectorAll('a[href^="start-a-project.html"]').forEach((a) => { a.href = `start-a-project.html?from=${source}`; });
    document.querySelectorAll('a[href^="index.html#"]').forEach((a) => { a.href = a.getAttribute('href').replace('#', `?from=${source}#`); });
  }
  // Visitors from Instagram already know the way there.
  if (source === 'Instagram') document.querySelector('.links-buttons a[href*="instagram.com"]').remove();
  let data;
  // The page already holds the posts it was published with, so a failed request changes nothing.
  try { data = await (await fetch('/links-data')).json(); } catch { return; }

  if (data.posts?.length) document.querySelector('#links-posts').replaceChildren(...data.posts.map((post) => {
    const item = make('li'), a = outside(post.link, 'links-post');
    a.append(make('strong', '', post.title)); if (post.text) a.append(make('span', '', post.text)); item.append(a); return item;
  }));
  mark();

  if (data.shop?.length) {
    const groups = new Map();
    for (const item of data.shop) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
    document.querySelector('#links-shop-list').replaceChildren(...[...groups].flatMap(([group, items]) => {
      const list = make('ul', 'links-shop-grid');
      list.append(...items.map((item) => {
        const li = make('li'), a = outside(item.link, 'links-product');
        if (item.photo) {
          const img = make('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
          img.addEventListener('error', () => img.remove(), { once: true }); img.src = item.photo; a.append(img);
        }
        a.append(make('strong', '', item.name)); if (item.note) a.append(make('span', '', item.note)); li.append(a); return li;
      }));
      return group ? [make('h3', '', group), list] : [list];
    }));
    document.querySelector('#links-shop').hidden = false;
  }
})();
