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

  const menu = document.querySelector('.menu-button');
  const nav = document.querySelector('#site-nav');
  menu.hidden = false;
  const setMenu = (open) => {
    menu.setAttribute('aria-expanded', String(open)); nav.classList.toggle('is-open', open);
    menu.innerHTML = open ? 'Close <span aria-hidden="true">−</span>' : 'Menu <span aria-hidden="true">+</span>';
  };
  menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', (event) => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { setMenu(false); menu.focus(); }
  });
  window.matchMedia('(min-width: 801px)').addEventListener('change', () => setMenu(false));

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
  form.addEventListener('submit', (event) => {
    event.preventDefault(); if (!validate()) return;
    const values = new FormData(form);
    const items = [
      ['Project type', values.get('projectType')], ['Support', values.getAll('services').join(', ') || 'Not specified'],
      ['Name', String(values.get('name')).trim()], ['Email', String(values.get('email')).trim()],
      ['Phone', values.get('phone') || 'Not specified'], ['Project location', values.get('location') || 'Not specified'], ['Space notes', values.get('details') || 'Not specified']
    ];
    summary.replaceChildren();
    items.forEach(([label, value]) => {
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
  }
  let sending = false;
  send.addEventListener('click', async () => {
    if (sending) return;
    status.hidden = false;
    if (!configured) {
      status.textContent = 'Online inquiries are not active yet. Nothing was sent. Your details are still here; please email heather@kingchingaya.com.';
      status.focus(); return;
    }
    if (!navigator.onLine) {
      status.textContent = 'You appear to be offline. Nothing was sent. Reconnect and try again; your details are still here.';
      status.focus(); return;
    }
    sending = true; send.disabled = true; edit.disabled = true; review.setAttribute('aria-busy', 'true');
    status.textContent = 'Sending your inquiry…';
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(endpoint, {method: 'POST', body: new FormData(form), headers: {'Accept': 'application/json'}, signal: controller.signal});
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
  document.querySelector('#start-over').addEventListener('click', () => { form.reset(); clearInvalid(); confirmation.hidden = true; fields.hidden = false; form.querySelector('[name="projectType"]').focus(); });
  fields.disabled = false;
})();
