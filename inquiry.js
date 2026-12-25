(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js-ready');
  const syncMotion = () => root.classList.toggle('motion-ready', !reduced.matches);
  syncMotion(); reduced.addEventListener('change', syncMotion);
  const syncHidden = () => root.classList.toggle('document-hidden', document.hidden);
  syncHidden(); document.addEventListener('visibilitychange', syncHidden);

  // Enlarged text can give the menu a second line; places a link leads to must still stop below it.
  const header = document.querySelector('.site-header');
  new ResizeObserver(() => { root.style.scrollPaddingTop = `${header.offsetHeight + 16}px`; }).observe(header);

  // Native fragment navigation stays available without JavaScript; enhance its keyboard focus.
  const focusHashTarget = () => {
    const target = document.getElementById(location.hash.slice(1));
    if (target && target.matches('main, main section')) {
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  };
  focusHashTarget();
  window.addEventListener('hashchange', focusHashTarget);


})();(()=>{
const form=document.querySelector('#inquiry-form');

  const fields = document.querySelector('#form-fields');
  const review = document.querySelector('#review-panel');
  const confirmation = document.querySelector('#confirmation-panel');
  const error = document.querySelector('#form-error');
  const summary = document.querySelector('#review-summary');
  const clearInvalid = () => {
    form.querySelectorAll('[aria-invalid]').forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
    error.hidden = true; error.textContent = '';
  };
  // The form opens one page at a time. Going back or forward, also with the browser's own buttons, keeps every answer.
  const pages = [...form.querySelectorAll('.form-page')], REVIEW = pages.length;
  const pageTitle = document.querySelector('#form-page-title'), back = document.querySelector('#form-back'), next = document.querySelector('#form-next');
  // One inquiry, from its first page until it is sent. The number lives only in this page.
  const newId = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
  let page = 0, draft = newId();
  function show(to) {
    page = to; review.hidden = to !== REVIEW; fields.hidden = to === REVIEW; status.hidden = true;
    if (to === REVIEW) { showPanel(review); return; }
    pages.forEach((part, i) => { part.hidden = i !== to; });
    pageTitle.textContent = `Page ${to + 1} of ${pages.length}: ${pages[to].dataset.title}`;
    document.querySelector('#form-progress').value = to + 1; back.hidden = to === 0;
    const [label, arrow] = next.children, last = to === pages.length - 1;
    label.textContent = last ? 'Review inquiry' : 'Next'; arrow.textContent = last ? '↗' : '→';
    pageTitle.focus({ preventScroll: true }); pageTitle.scrollIntoView({ block: 'start' });
  }
  // The entry being left is marked with what it shows, so Back returns there even if it came from a skip link or a reload.
  // The review's entry keeps its old mark: after sending, Back must not reopen it.
  const go = (to) => { if (page !== REVIEW) history.replaceState({ formPage: page, draft }, ''); show(to); history.pushState({ formPage: to, draft }, ''); };
  history.replaceState({ formPage: 0, draft }, '');
  window.addEventListener('popstate', ({ state }) => {
    if (!Number.isInteger(state?.formPage) || sending) return;
    // Left over from an inquiry that was sent, or from before a reload: those pages are gone, so step past them.
    if (state.draft !== draft) { history.back(); return; }
    if (state.formPage === REVIEW) { if (validate()) { fillSummary(); show(REVIEW); } } else show(state.formPage);
  });
  // Checks the pages up to the open one; a problem on an earlier page opens that page.
  function validate() {
    clearInvalid();
    const rules = [
      [form.querySelector('[name="projectType"]'), () => !!form.querySelector('[name="projectType"]:checked'), 'Choose a project type.'],
      [form.querySelector('#name'), () => !!form.querySelector('#name').value.trim(), 'Enter your name.'],
      [form.querySelector('#email'), () => form.querySelector('#email').checkValidity(), 'Enter a valid email address.']
    ];
    for (const [field, valid, message] of rules) {
      if (!valid()) {
        const at = pages.indexOf(field.closest('.form-page'));
        if (at !== page) show(at);
        // The message sits with the field it is about, and both are scrolled into view together.
        const group = field.closest('.field, fieldset');
        group.append(error);
        error.textContent = message; error.hidden = false;
        field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-describedby', 'form-error');
        field.focus({ preventScroll: true }); group.scrollIntoView({ block: 'center' });
        return false;
      }
    }
    return true;
  }
  // The message goes away as soon as the visitor changes the field it was about.
  form.addEventListener('input', (event) => { if (form.querySelector('[aria-invalid]')?.name === event.target.name) clearInvalid(); });
  // Focus alone would scroll a tall panel to its buttons; show it from its heading.
  const showPanel = (panel) => { panel.hidden = false; panel.focus({ preventScroll: true }); panel.scrollIntoView({ block: 'start' }); };
  // Commercial and Other open a line to describe the space.
  const rooms = [...form.querySelectorAll('[name="rooms"]')];
  const fillIn = (box) => box.closest('label').parentElement.querySelector(':scope > .fill-in');
  const syncRooms = () => rooms.forEach((box) => { if (fillIn(box)) fillIn(box).hidden = !box.checked; });
  form.addEventListener('change', syncRooms); syncRooms();
  window.addEventListener('pageshow', syncRooms); // Back restores the ticks only after this script has run.
  const chosenRooms = (short = String) => rooms.filter((box) => box.checked).map((box) => {
    const text = fillIn(box)?.querySelector('input')?.value.trim();
    return text ? `${box.value} (${short(text)})` : box.value;
  });

  // Photos stay in this page until the visitor sends the inquiry. Large ones are made smaller, which also keeps the upload quick.
  const MAX_PHOTOS = 10, MAX_BYTES = 25 * 1024 * 1024;
  const picker = document.querySelector('#photos'), photoList = document.querySelector('#photo-list'), photoStatus = document.querySelector('#photos-status');
  let photos = [], queue = Promise.resolve();
  // Some computers give no type for iPhone photos, so the file name decides there.
  const isPhoto = (file) => (file.type ? file.type.startsWith('image/') : /\.(heic|heif|jpe?g|png|webp|avif|gif|tiff?)$/i.test(file.name));
  async function shrink(photo) {
    try {
      const image = await createImageBitmap(photo.file, { imageOrientation: 'from-image' });
      // The shorter side decides, so long screenshots stay readable; 12 megapixels is the ceiling.
      const scale = Math.min(1, 2000 / Math.min(image.width, image.height), Math.sqrt(12e6 / (image.width * image.height)));
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
      const pen = canvas.getContext('2d'); pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
      let blob;
      // Ten photos have to fit in one email, so a very detailed one is compressed a little more.
      for (const quality of [0.85, 0.7, 0.5]) {
        blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
        if (!blob || blob.size <= 1_700_000) break;
      }
      if (blob && blob.size < photo.file.size) photo.file = new File([blob], photo.file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch (e) { /* A format this browser cannot open is sent as it is. */ }
  }
  const countPhotos = () => (photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'} added.` : '');
  function removePhoto(photo) {
    const at = photos.indexOf(photo);
    photos.splice(at, 1); URL.revokeObjectURL(photo.url); photo.row.remove();
    photoStatus.textContent = countPhotos() || 'No photos added.';
    (photos[at] || photos[at - 1])?.row.querySelector('button').focus();
    if (!photos.length) picker.focus();
  }
  picker.addEventListener('change', () => {
    const problems = [];
    for (const file of picker.files) {
      if (!isPhoto(file)) { problems.push(`${file.name} is not a photo.`); continue; }
      if (file.size > MAX_BYTES) { problems.push(`${file.name} is larger than 25 MB.`); continue; }
      if (photos.length === MAX_PHOTOS) { problems.push(`Only the first ${MAX_PHOTOS} photos were kept.`); break; }
      const photo = { file, url: URL.createObjectURL(file), row: document.createElement('li') };
      const image = document.createElement('img'); image.alt = ''; image.src = photo.url; image.onerror = () => image.remove();
      const name = document.createElement('span'); name.textContent = file.name;
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove photo ${file.name}`); remove.addEventListener('click', () => removePhoto(photo));
      photo.row.append(image, name, remove); photoList.append(photo.row); photos.push(photo);
      // One at a time: ten large photos opened together could exhaust a phone's memory.
      photo.ready = queue = queue.then(() => (photos.includes(photo) ? shrink(photo) : null));
    }
    picker.value = '';
    photoStatus.textContent = [countPhotos(), ...problems].filter(Boolean).join(' ');
  });
  const clearPhotos = () => { photos.forEach((photo) => URL.revokeObjectURL(photo.url)); photos = []; photoList.replaceChildren(); photoStatus.textContent = ''; };

  // The answers go as one short message; the photos have already gone ahead of it, one at a time.
  const message = (extra) => {
    const values = new FormData(form), data = { services: values.getAll('services').join(', '), rooms: chosenRooms().join(', '), draft, ...extra };
    for (const name of ['projectType', 'budget', 'timeline', 'name', 'email', 'phone', 'location', 'details', 'leaveEmpty']) data[name] = values.get(name) || '';
    // Set by the Instagram and TikTok links pages (links.js).
    data.cameFrom = new URLSearchParams(location.search).get('from') || '';
    return JSON.stringify(data);
  };
  // `short` lets the email shorten what visitors typed, never their choices.
  const answers = (short = String) => {
    const values = new FormData(form), typed = (name) => short(String(values.get(name)).trim()) || 'Not specified';
    return [
      ['Project type', values.get('projectType')], ['Support', values.getAll('services').join(', ') || 'Not specified'],
      ['Spaces', chosenRooms(short).join(', ') || 'Not specified'],
      ['Budget', typed('budget')], ['Would like to begin', values.get('timeline') || 'Not specified'],
      ['Name', typed('name')], ['Email', String(values.get('email')).trim()],
      ['Phone', typed('phone')], ['Project location', typed('location')], ['Space notes', typed('details')],
      ['Photos', photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}` : 'None']
    ];
  };
  function fillSummary() {
    summary.replaceChildren();
    answers().forEach(([label, value]) => {
      const row = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = value; row.append(dt, dd); summary.append(row);
    });
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault(); if (page === REVIEW || !validate()) return;
    share(page + 1);
    if (page + 1 === REVIEW) fillSummary();
    go(page + 1);
  });
  // The second half of a double click would land on whatever the new page has at that spot.
  let turned = null;
  for (const type of ['mousedown', 'click']) form.addEventListener(type, (event) => {
    if (type === 'click' && !event.detail) return; // From the keyboard.
    if (turned && event.timeStamp - turned.timeStamp < 500 && Math.hypot(event.clientX - turned.clientX, event.clientY - turned.clientY) < 30) { event.preventDefault(); event.stopPropagation(); if (type === 'click') turned = event; }
    else if (type === 'click') turned = event.target.closest('#form-next, #form-back, #edit-inquiry, #confirm-inquiry') ? event : null;
  }, true);
  back.addEventListener('click', () => { clearInvalid(); go(page - 1); });
  document.querySelector('#edit-inquiry').addEventListener('click', () => { if (!sending) go(REVIEW - 1); });
  const send = document.querySelector('#confirm-inquiry');
  const edit = document.querySelector('#edit-inquiry');
  const status = document.querySelector('#delivery-status');
  // Set by the build on Vercel once the mailbox and the photo storage are connected (scripts/build_site.mjs).
  const endpoint = form.dataset.inquiryEndpoint;
  const configured = endpoint === '/api/inquiry';
  if (configured) {
    document.querySelector('.preview-note p').textContent = 'When you send the form, it comes straight to my inbox. You can also email me directly.';
    document.querySelector('#review-note').textContent = 'Please check your details. When you send your inquiry, it comes straight to my inbox.';
    send.firstChild.data = 'Send inquiry ';
    document.querySelector('#form-footnote').textContent = 'When you press the button, your answers so far are shared with me, even if you don’t finish the form. Photos are shared only when you send it.';
  }
  // A finished page is kept on the server, so Heather hears about an inquiry that is never sent (server/inquiry.mjs).
  // It never holds the visitor up, and nothing is said about it when it fails: only the finished inquiry is confirmed.
  let reached = 0, sharedPage = 0, lastShared = '', shared = Promise.resolve();
  function share(finished) {
    if (!configured) return;
    reached = Math.max(reached, finished);
    const body = message({ page: reached });
    if (body === lastShared) return;
    lastShared = body;
    // A corrected page waits for its first version, which could otherwise arrive last; a new page never waits.
    const before = reached === sharedPage ? shared : Promise.resolve();
    sharedPage = reached;
    const request = before.then(() => post('/api/progress', body, 'application/json', 10000, true)).catch(() => { if (lastShared === body) lastShared = ''; });
    shared = Promise.all([shared, request]);
  }
  // Until direct sending is connected, the visitor's own email app carries the inquiry. Some apps refuse links over about 2,000 characters.
  // The longest answers are shortened first, so a short note always stays whole.
  function emailDraft() {
    let room = 1900, shortened = false;
    const short = (text) => {
      if (encodeURIComponent(text).length <= room) return text;
      const letters = [...text]; shortened = true;
      while (letters.length && encodeURIComponent(letters.join('')).length > room) letters.pop();
      return `${letters.join('')}…`;
    };
    const link = () => {
      const items = answers(short);
      return `mailto:heather@kingchingaya.com?subject=${encodeURIComponent(`Project inquiry from ${items.find(([label]) => label === 'Name')[1]}`)}&body=${encodeURIComponent(items.map(([label, value]) => `${label}: ${value}`).join('\r\n'))}`;
    };
    let href = link();
    while (href.length > 1900 && room > 50) { room -= 25; href = link(); }
    return { href, shortened };
  }
  // Used only when nothing can have reached Heather, so the page never leaves that open without reason.
  class Unsent extends Error {}
  const named = (list) => `${list.map((photo) => `“${photo.file.name}”`).join(', ')} ${list.length === 1 ? 'is' : 'are'}`;
  async function post(to, body, type, patience, keepalive = false) {
    const response = await fetch(to, { method: 'POST', body, headers: { 'Content-Type': type, Accept: 'application/json' }, keepalive, signal: AbortSignal.timeout(patience) });
    const result = await response.json();
    if (response.ok && result.ok === true) return result;
    throw Object.assign(result.sent === false ? new Unsent() : new Error('Delivery not confirmed'), { status: response.status });
  }
  let sending = false;
  send.addEventListener('click', async () => {
    if (sending) return;
    status.hidden = false;
    if (!configured) {
      const draft = emailDraft(), open = document.createElement('a');
      status.textContent = 'Your email app should open with these details. Nothing was sent yet: please press send in your email.'
        + (photos.length ? ' Please attach your photos there too.' : '') + (draft.shortened ? ' Some answers were too long for the email, so please paste the rest from this page.' : '')
        + ' If no email opens, write to heather@kingchingaya.com. ';
      open.href = draft.href; open.textContent = 'Open the email again'; status.append(open); open.click();
      status.focus(); return;
    }
    if (!navigator.onLine) {
      status.textContent = 'You appear to be offline. Nothing was sent. Reconnect and try again; your details are still here.';
      status.focus(); return;
    }
    // The buttons only look and announce as unavailable: a disabled one would drop the keyboard focus.
    sending = true; [send, edit].forEach((button) => button.setAttribute('aria-disabled', 'true'));
    status.textContent = 'Sending your inquiry…';
    try {
      await Promise.all(photos.map((photo) => photo.ready));
      const tooLarge = photos.filter((photo) => photo.file.size > 4_000_000);
      if (tooLarge.length) throw new Unsent(`${named(tooLarge)} too large to send. Please remove ${tooLarge.length === 1 ? 'it' : 'them'} here and email ${tooLarge.length === 1 ? 'it' : 'them'} to me instead.`);
      if (photos.reduce((total, photo) => total + photo.file.size, 0) > 18_000_000) throw new Unsent('Together these photos are too large for one email. Please remove a few and send those to me by email.');
      const sentPhotos = [];
      for (const [i, photo] of photos.entries()) {
        status.textContent = `Sending photo ${i + 1} of ${photos.length}…`;
        const { photo: stored } = await post('/api/photo', photo.file, 'application/octet-stream', 90000).catch((e) => {
          throw new Unsent(e.status === 415 ? `“${photo.file.name}” is not a photo I can receive. Please remove it here and email it to me instead.` : '');
        });
        sentPhotos.push({ photo: stored, name: photo.file.name });
      }
      status.textContent = 'Sending your inquiry…';
      await shared; // Otherwise a slow page could arrive after the finished inquiry and look unfinished.
      await post(endpoint, message({ photos: sentPhotos }), 'application/json', 75000);
      status.hidden = true; status.textContent = ''; review.hidden = true; showPanel(confirmation);
      draft = newId(); reached = sharedPage = 0; lastShared = '';
    } catch (e) {
      status.textContent = e instanceof Unsent
        ? `Your inquiry was not sent, and your details are still here. ${e.message || 'Please try again in a moment, or write to heather@kingchingaya.com.'}`
        : 'I could not confirm that your inquiry arrived. Your details are still here. Please write to heather@kingchingaya.com so it does not get lost.';
      status.focus();
    } finally {
      sending = false; [send, edit].forEach((button) => button.removeAttribute('aria-disabled'));
    }
  });
  document.querySelector('#start-over').addEventListener('click', () => { form.reset(); clearPhotos(); syncRooms(); clearInvalid(); confirmation.hidden = true; go(0); });
  fields.disabled = false;
})();
