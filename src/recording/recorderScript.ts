/**
 * In-page recorder script (plain JavaScript string so no transpiler helpers leak in).
 * Captures semantic actions and checkpoint assertions, never coordinates, and never the values of
 * sensitive fields. Communicates only through the exposed `__studioRecord` binding.
 */
export const RECORDER_SCRIPT = String.raw`
(() => {
  if (window.top !== window || window.__studioRecorderInstalled) return;
  window.__studioRecorderInstalled = true;
  const SENSITIVE = /pass(word)?|secret|token|otp|pin|card|cvv|ssn|api[-_]?key/i;
  let armed = null;

  const implicitRole = (el) => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a' && el.hasAttribute('href')) return 'link';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'input') {
      if (['submit', 'button', 'reset'].includes(type)) return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      if (['', 'text', 'email', 'tel', 'url'].includes(type)) return 'textbox';
    }
    return undefined;
  };
  const labelFor = (el) => {
    const id = el.getAttribute('id');
    if (id) {
      const l = document.querySelector('label[for="' + CSS.escape(id) + '"]');
      if (l && l.textContent) return l.textContent.trim();
    }
    const wrap = el.closest('label');
    return wrap && wrap.textContent ? wrap.textContent.trim() : undefined;
  };
  const accName = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim();
    const tag = el.tagName.toLowerCase();
    if (['input', 'select', 'textarea'].includes(tag)) {
      const type = el.getAttribute('type');
      if (type === 'submit' || type === 'button') return el.value;
      return labelFor(el) || el.getAttribute('title') || el.getAttribute('placeholder') || undefined;
    }
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, 120) : (el.getAttribute('title') || undefined);
  };
  const container = (el) => {
    const c = el.parentElement && el.parentElement.closest('[data-testid], form[aria-label], section[aria-label], main, nav, header');
    if (!c) return undefined;
    return c.getAttribute('data-testid') || c.getAttribute('aria-label') || c.tagName.toLowerCase();
  };
  const isSensitive = (el) => {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'password') return true;
    return [el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('autocomplete'), labelFor(el)].some((v) => v && SENSITIVE.test(v));
  };
  const interactive = (target) => {
    if (!(target instanceof Element)) return null;
    return target.closest('button, a[href], input, select, textarea, [role=button], [role=link], [role=checkbox], [role=tab], [data-testid]') || target;
  };
  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const role = implicitRole(el);
    const name = accName(el);
    const label = ['input', 'select', 'textarea'].includes(tag) ? labelFor(el) : undefined;
    const testId = el.getAttribute('data-testid') || undefined;
    const placeholder = el.getAttribute('placeholder') || undefined;
    const candidates = [];
    if (testId) candidates.push({ strategy: 'testId', value: testId });
    if (role && name) candidates.push({ strategy: 'role', role, name });
    if (label) candidates.push({ strategy: 'label', value: label });
    if (placeholder) candidates.push({ strategy: 'placeholder', value: placeholder });
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (text && text.length <= 60 && !['input', 'select', 'textarea'].includes(tag)) candidates.push({ strategy: 'text', value: text });
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) candidates.push({ strategy: 'css', value: '#' + el.id });
    return {
      candidates,
      element: { tag, role, name, testId, label, placeholder, type: el.getAttribute('type') || undefined, container: container(el), text: text.slice(0, 120) || undefined }
    };
  };
  const send = (payload) => {
    try { window.__studioRecord(Object.assign({ url: location.href, ts: Date.now() }, payload)); } catch (e) { /* binding unavailable */ }
  };

  // Checkpoint toolbar in a shadow root; its own clicks are excluded from the recording via composedPath.
  const host = document.createElement('div');
  host.setAttribute('data-studio-recorder', '');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>.bar{position:fixed;z-index:2147483647;right:12px;bottom:12px;display:flex;gap:6px;align-items:center;background:#111827;color:#fff;font:12px system-ui;padding:8px 10px;border-radius:10px;box-shadow:0 6px 24px #0006}button{font:inherit;border:1px solid #4b5563;background:#1f2937;color:#fff;border-radius:6px;padding:5px 8px;cursor:pointer}button[aria-pressed=true]{background:#f59e0b;color:#111}.dot{width:8px;height:8px;border-radius:50%;background:#ef4444;display:inline-block}</style>' +
    '<div class="bar" role="toolbar" aria-label="Studio recorder"><span class="dot"></span><span>Recording</span>' +
    '<button data-a="visible" aria-pressed="false">Assert visible</button><button data-a="textEquals" aria-pressed="false">Assert text</button><button data-a="valueEquals" aria-pressed="false">Assert value</button></div>';
  const buttons = Array.from(root.querySelectorAll('button'));
  buttons.forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    armed = armed === b.dataset.a ? null : b.dataset.a;
    buttons.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.a === armed)));
  }));
  const mount = () => { if (document.body && !host.isConnected) document.body.appendChild(host); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();

  document.addEventListener('click', (ev) => {
    if (ev.composedPath().includes(host)) return;
    const el = interactive(ev.target);
    if (!el) return;
    if (armed) {
      ev.preventDefault();
      ev.stopPropagation();
      const d = describe(el);
      const value = armed === 'valueEquals' ? (isSensitive(el) ? undefined : el.value) : undefined;
      send({ kind: 'assert', assertion: armed, expected: armed === 'textEquals' ? d.element.text : value, candidates: d.candidates, element: d.element });
      armed = null;
      buttons.forEach((x) => x.setAttribute('aria-pressed', 'false'));
      return;
    }
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'select' || (tag === 'input' && !['submit', 'button', 'reset', 'checkbox', 'radio', 'image'].includes(type)) || tag === 'textarea') return;
    if (tag === 'input' && (type === 'checkbox' || type === 'radio')) return;
    const d = describe(el);
    send({ kind: 'click', candidates: d.candidates, element: d.element });
  }, true);

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!(el instanceof Element)) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const d = describe(el);
    if (tag === 'select') return send({ kind: 'select', value: el.value, candidates: d.candidates, element: d.element });
    if (type === 'checkbox' || type === 'radio') return send({ kind: 'check', checked: el.checked, candidates: d.candidates, element: d.element });
    if (tag === 'input' || tag === 'textarea') {
      const sensitive = isSensitive(el);
      return send({ kind: 'fill', value: sensitive ? undefined : String(el.value).slice(0, 500), sensitive, candidates: d.candidates, element: d.element });
    }
  }, true);

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const el = ev.target;
    if (!(el instanceof Element) || !['input', 'textarea'].includes(el.tagName.toLowerCase())) return;
    const d = describe(el);
    const sensitive = isSensitive(el);
    send({ kind: 'fill', value: sensitive ? undefined : String(el.value).slice(0, 500), sensitive, candidates: d.candidates, element: d.element });
    send({ kind: 'unsupported', detail: 'Enter key pressed in ' + (d.element.name || d.element.tag) + '. Keyboard submission is not a supported action; add an explicit click on the submit button instead.', candidates: d.candidates, element: d.element });
  }, true);
})();
`;
