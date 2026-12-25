// Copies only the files the pages use into public/, which is what Vercel serves. The repository's originals stay out.
// node scripts/build_site.mjs [another empty folder]
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setting } from '../server/settings.mjs';

const root = path.resolve(import.meta.dirname, '..'), out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'public');
const texts = ['index.html', 'start-a-project.html', 'floor-plan.html', 'links.html', 'styles.css', 'app.js', 'inquiry.js', 'links.js', 'robots.txt', 'sitemap.xml'];
if (!process.argv[2]) await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const used = new Set();
for (const name of texts) {
  let text = await readFile(path.join(root, name), 'utf8');
  const visible = text.replace(/<!--[\s\S]*?-->/g, '').replace(/data-strip="[^"]*"/g, '');
  for (const [file] of visible.matchAll(/assets\/[\w./-]+\.(?:png|webp|jpe?g|svg|ttf|woff2)/g)) used.add(file);
  if (name === 'start-a-project.html') {
    // Direct sending is switched on only when the mailbox and the photo storage are both connected; until then the form
    // opens the visitor's own email instead.
    const ready = setting('GMAIL_USER') && setting('GMAIL_APP_PASSWORD') && (setting('BLOB_STORE_ID') || setting('BLOB_READ_WRITE_TOKEN'));
    if (ready) {
      const off = 'data-inquiry-endpoint=""';
      if (!text.includes(off)) throw new Error('The inquiry form has no delivery setting.');
      text = text.replace(off, 'data-inquiry-endpoint="/api/inquiry"');
    }
    console.log(ready ? 'Inquiry form: sends directly.' : 'Inquiry form: opens the visitor\'s email (mailbox or photo storage not connected).');
  }
  // Visit counts (Vercel Web Analytics, no cookies) belong to the public site only, not to previews or tests.
  if (process.env.VERCEL_ENV === 'production' && name.endsWith('.html')) text = text.replace('</body>', '<script defer src="/_vercel/insights/script.js"></script></body>');
  await writeFile(path.join(out, name), text);
}
// Each font's licence travels with it.
for (const file of await readdir(path.join(root, 'assets/fonts'))) if (file.endsWith('.txt')) used.add(`assets/fonts/${file}`);
for (const file of used) await cp(path.join(root, file), path.join(out, file));
console.log(`${texts.length} pages and scripts, ${used.size} images and fonts.`);
