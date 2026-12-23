(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js-ready');
  const syncMotion = () => root.classList.toggle('motion-ready', !reduced.matches);
  syncMotion(); reduced.addEventListener('change', syncMotion);
  const syncHidden = () => root.classList.toggle('document-hidden', document.hidden);
  syncHidden(); document.addEventListener('visibilitychange', syncHidden);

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
  function validate() {
    clearInvalid();
    const rules = [
      [form.querySelector('[name="projectType"]'), () => !!form.querySelector('[name="projectType"]:checked'), 'Choose a project type.'],
      [form.querySelector('#name'), () => !!form.querySelector('#name').value.trim(), 'Enter your name.'],
      [form.querySelector('#email'), () => form.querySelector('#email').checkValidity(), 'Enter a valid email address.']
    ];
    for (const [field, valid, message] of rules) {
      if (!valid()) {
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
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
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

  // One readable value per question, so nothing depends on how a form service treats repeated names.
  async function payload() {
    const values = new FormData(form), data = new FormData();
    for (const name of ['projectType', 'budget', 'timeline', 'name', 'email', 'phone', 'location', 'details']) data.append(name, values.get(name) || '');
    data.append('services', values.getAll('services').join(', ')); data.append('rooms', chosenRooms().join(', '));
    await Promise.all(photos.map((photo) => photo.ready));
    photos.forEach((photo, i) => data.append(`photo_${i + 1}`, photo.file, photo.file.name));
    return data;
  }
  // `short` lets the email shorten what visitors typed, never their choices.
  const answers = (short = String) => {
    const values = new FormData(form), typed = (name) => short(String(values.get(name)).trim()) || 'Not specified';
    return [
      ['Project type', values.get('projectType')], ['Support', values.getAll('services').join(', ') || 'Not specified'],
      ['Spaces', chosenRooms(short).join(', ') || 'Not specified'],
      ['Budget', values.get('budget') || 'Not specified'], ['Would like to begin', values.get('timeline') || 'Not specified'],
      ['Name', typed('name')], ['Email', String(values.get('email')).trim()],
      ['Phone', typed('phone')], ['Project location', typed('location')], ['Space notes', typed('details')],
      ['Photos', photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}` : 'None']
    ];
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault(); if (!validate()) return;
    summary.replaceChildren();
    answers().forEach(([label, value]) => {
      const row = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = value; row.append(dt, dd); summary.append(row);
    });
    fields.hidden = true; showPanel(review);
  });
  document.querySelector('#edit-inquiry').addEventListener('click', () => { review.hidden = true; fields.hidden = false; status.hidden = true; form.querySelector('#name').focus(); });
  const send = document.querySelector('#confirm-inquiry');
  const edit = document.querySelector('#edit-inquiry');
  const status = document.querySelector('#delivery-status');
  const endpoint = form.dataset.formspreeEndpoint.trim();
  const configured = /^https:\/\/formspree\.io\/f\/[a-zA-Z0-9]+$/.test(endpoint);
  if (configured) {
    document.querySelector('.preview-note p').textContent = 'Tell me about your space. Your inquiry will be sent to Heather through Formspree.';
    document.querySelector('#review-note').textContent = 'Please check your details before sending. Your inquiry will go to Heather through Formspree.';
    send.firstChild.data = 'Send inquiry ';
  }
  // Until a form service is connected, the visitor's own email app carries the inquiry. Some apps refuse links over about 2,000 characters.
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
    sending = true; send.disabled = true; edit.disabled = true; review.setAttribute('aria-busy', 'true');
    status.textContent = 'Sending your inquiry…';
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), photos.length ? 45000 : 20000);
    try {
      const response = await fetch(endpoint, {method: 'POST', body: await payload(), headers: {'Accept': 'application/json'}, signal: controller.signal});
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw new Error('Delivery not confirmed');
      review.hidden = true; showPanel(confirmation);
    } catch (e) {
      status.textContent = 'We could not confirm delivery. Your details are still here. Please email Heather, or check before trying again to avoid a duplicate inquiry.';
      status.focus();
    } finally {
      clearTimeout(deadline); sending = false; send.disabled = false; edit.disabled = false; review.removeAttribute('aria-busy');
    }
  });
  document.querySelector('#start-over').addEventListener('click', () => { form.reset(); clearPhotos(); syncRooms(); clearInvalid(); confirmation.hidden = true; fields.hidden = false; form.querySelector('[name="projectType"]').focus(); });
  fields.disabled = false;
})();
