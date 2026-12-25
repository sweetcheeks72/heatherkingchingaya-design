import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { letter, readInquiry } from '../server/inquiry.mjs';
import { FEED, linksHandler, readPosts, readShop, webAddress } from '../server/links.mjs';

const item = (n) => `<item><title><![CDATA[Post ${n} &#8217;s &amp; <b>more</b>]]></title><description><![CDATA[About ${n}]]></description><link>https://kingchingayadesign.substack.com/p/${n}</link><content:encoded><![CDATA[<title>no</title><link>https://bad.example</link>]]></content:encoded></item>`;
const feed = `<rss><channel><title>Sub</title>${[1, 2, 3, 4].map(item).join('')}</channel></rss>`;
const csv = 'Group,Name,Link,Photo,Note,Show\r\nLiving room,"Lamp, ""red""",shop.example/lamp,https://img.example/a.jpg,"Warm\nlight",\r\nLiving room,Hidden,https://x.example,,,No\r\n,Bad,javascript:alert(1),,,\r\n,,https://noname.example,,,\r\n,Chair,https://y.example/c,http://img.example/b.jpg,,Yes\r\n';

test('newest three posts, as plain text', () => {
  const posts = readPosts(feed);
  assert.deepEqual(posts[0], { title: 'Post 1 ’s & more', text: 'About 1', link: 'https://kingchingayadesign.substack.com/p/1' });
  assert.equal(posts.length, 3);
});
test('sheet rows: quotes, hidden rows and unusable links', () => {
  assert.deepEqual(readShop(csv), [
    { group: 'Living room', name: 'Lamp, "red"', link: 'https://shop.example/lamp', photo: 'https://img.example/a.jpg', note: 'Warm light' },
    { group: '', name: 'Chair', link: 'https://y.example/c', photo: '', note: '' }]);
  assert.throws(() => readShop('<!doctype html><title>Sign in</title>'));
});
test('only web addresses', () => {
  for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://user:pw@a.example', 'lamp']) assert.equal(webAddress(bad), '');
});
test('answers: whole, without a sheet, and with a failure', async () => {
  const fetch = async (url) => new Response(url === FEED ? feed : csv);
  const whole = await linksHandler({ fetch, sheet: 'abc' })(); const data = await whole.json();
  assert.equal(whole.status, 200); assert.equal(data.shop.length, 2); assert.match(whole.headers.get('cache-control'), /s-maxage=300/);
  assert.deepEqual((await (await linksHandler({ fetch, sheet: '' })()).json()).shop, []);
  const broken = await linksHandler({ fetch: async (url) => url === FEED ? new Response(feed) : new Response('', { status: 401 }), sheet: 'abc', log() {} })();
  assert.equal(broken.status, 503); assert.equal(broken.headers.get('cache-control'), 'no-store');
  const rest = await broken.json(); assert.equal(rest.shop, null); assert.equal(rest.posts.length, 3);
});
test('Instagram and TikTok have their own addresses, and an inquiry names them', async () => {
  const { rewrites } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  for (const source of ['/links', '/instagram', '/tiktok']) assert.equal(rewrites.find((r) => r.source === source)?.destination, '/links.html');
  const text = (cameFrom) => letter(readInquiry({ projectType: 'Residential', name: 'A', email: 'a@example.com', cameFrom }), [], 'x@example.com').text;
  assert.match(text('TikTok'), /^Came from: TikTok links page\nProject type: Residential/);
  for (const other of ['', undefined, 'x\ny', 5]) assert.match(text(other), /^Project type: Residential/);
});
