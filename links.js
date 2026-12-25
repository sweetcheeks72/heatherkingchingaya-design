(async () => {
  'use strict';
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text) el.textContent = text; return el; };
  const outside = (link, className) => { const a = make('a', className); a.href = link; a.target = '_blank'; a.rel = 'noopener'; return a; };
  let data;
  // The page already holds the posts it was published with, so a failed request changes nothing.
  try { data = await (await fetch('/links-data')).json(); } catch { return; }

  if (data.posts?.length) document.querySelector('#links-posts').replaceChildren(...data.posts.map((post) => {
    const item = make('li'), a = outside(post.link, 'links-post');
    a.append(make('strong', '', post.title)); if (post.text) a.append(make('span', '', post.text)); item.append(a); return item;
  }));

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
