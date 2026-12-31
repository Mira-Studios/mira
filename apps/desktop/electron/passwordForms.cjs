/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, window, document, location, HTMLInputElement, Element, InputEvent, Event, setInterval, clearInterval, requestAnimationFrame, innerHeight, innerWidth */
// Finds sign-in forms for saved passwords. Runs apart from the page's own scripts, does nothing
// until a field is used, and never receives a password that the person did not choose to fill in.
const { ipcRenderer } = require('electron');

const secure = location.protocol === 'https:' ||
  (location.protocol === 'http:' && /^(localhost|.+\.localhost|127\.[\d.]+|\[::1\])$/.test(location.hostname));
if (secure) {
  // Sites switch a field to plain text to show what was typed.
  const seenPasswords = new WeakSet();
  let menu = null; // { field, count, index }
  let lastField = null;
  let watcher;

  const isPassword = (field) => {
    if (!(field instanceof HTMLInputElement)) return false;
    if (field.type === 'password' && !/\bcc-|one-time-code/.test(field.autocomplete) &&
      !(field.maxLength > 0 && field.maxLength < 5)) seenPasswords.add(field);
    return seenPasswords.has(field);
  };
  const isText = (field) => field instanceof HTMLInputElement && !isPassword(field) && ['text', 'email', 'tel'].includes(field.type);
  const isUsername = (field) => isText(field) &&
    (/\busername\b/.test(field.autocomplete) || /user|login|identifier|account/i.test(`${field.name} ${field.id}`));
  const visible = (field) => field.isConnected && field.checkVisibility({ visibilityProperty: true });
  const readForm = (field) => {
    const inputs = [...(field.form ?? field.getRootNode()).querySelectorAll('input')];
    for (const input of field.form?.elements ?? []) if (input instanceof HTMLInputElement && !inputs.includes(input)) inputs.push(input);
    const passwords = inputs.filter((input) => isPassword(input) && !input.disabled && visible(input));
    const before = passwords.length ? inputs.slice(0, inputs.indexOf(passwords[0])) : inputs;
    const username = inputs.find((input) => isText(input) && /\busername\b/.test(input.autocomplete)) ??
      before.filter((input) => isText(input) && visible(input)).at(-1) ??
      (passwords.length ? undefined : inputs.find(isUsername));
    return { passwords, username };
  };

  /** Left, bottom edge and width in the top page, which shares this frame's origin. */
  const placement = (field) => {
    const box = field.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) return null;
    let { left, bottom } = box;
    try {
      for (let frame = window; frame !== frame.parent; frame = frame.parent) {
        const outer = frame.frameElement.getBoundingClientRect();
        left += outer.left + frame.frameElement.clientLeft;
        bottom += outer.top + frame.frameElement.clientTop;
      }
    } catch { return null; }
    return [left, bottom, box.width];
  };
  const close = () => {
    if (!menu) return;
    menu = null;
    ipcRenderer.send('password-suggest-close');
  };
  const suggest = async (field) => {
    const password = isPassword(field);
    const { passwords, username } = readForm(field);
    const signsIn = password
      ? field.autocomplete !== 'new-password' && (passwords.length < 2 || field.autocomplete === 'current-password') && !field.value
      : field === username && passwords.length < 2 && (passwords.length === 1 || isUsername(field)) && passwords[0]?.autocomplete !== 'new-password';
    const rect = signsIn && !field.readOnly && placement(field);
    if (!rect) { close(); return; }
    const opened = menu = { field, count: 0, index: -1 };
    const count = await ipcRenderer.invoke('password-suggest', { rect, query: password ? '' : field.value }).catch(() => 0);
    if (menu !== opened) return;
    if (count) menu.count = count;
    else menu = null;
  };
  const target = (event) => event.composedPath()[0];

  window.addEventListener('focusin', (event) => {
    const field = target(event);
    if (isPassword(field) || isText(field)) void suggest(field);
    else close();
  }, true);
  window.addEventListener('pointerdown', (event) => {
    if (!event.isTrusted) return;
    const field = target(event);
    if (menu && field !== menu.field) close();
    // Clicking a field that already has the focus brings the list back.
    else if (!menu && field === document.activeElement && (isPassword(field) || isText(field))) void suggest(field);
  }, true);
  window.addEventListener('input', (event) => {
    if (event.isTrusted && (isPassword(target(event)) || isText(target(event)))) void suggest(target(event));
  }, true);
  let moving = false;
  const move = () => {
    if (!menu || moving) return;
    moving = true;
    requestAnimationFrame(() => { moving = false; if (menu) void suggest(menu.field); });
  };
  window.addEventListener('scroll', move, { capture: true, passive: true });
  window.addEventListener('resize', move);

  ipcRenderer.on('password-suggest-closed', () => { menu = null; });
  ipcRenderer.on('password-fill', (_event, login) => {
    const field = [document.activeElement, lastField].find((item) => item?.isConnected && (isPassword(item) || isText(item)));
    if (!field) return;
    const { passwords, username } = readForm(field);
    const set = (input, value) => {
      if (!input || input.readOnly || input.disabled) return;
      input.value = value;
      input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    if (login.username) set(username, login.username);
    set(passwords.find((input) => input.autocomplete === 'current-password') ?? passwords[0], login.password);
  });

  // Remember what was sent, so that Mira can offer to save it.
  window.addEventListener('focusin', (event) => {
    if (isPassword(target(event)) || isText(target(event))) lastField = target(event);
  }, true);
  const submitted = (field) => {
    if (!field?.isConnected) return;
    const { passwords, username } = readForm(field);
    const filled = passwords.filter((input) => input.value);
    if (!filled.length) {
      if (isText(username) && username.value) ipcRenderer.send('password-username', username.value);
      return;
    }
    // Forms that change a password also ask for the old one, and often for the new one twice.
    const chosen = filled.find((input) => input.autocomplete === 'new-password') ?? filled.at(-1);
    ipcRenderer.send('password-submitted', { username: username?.value ?? '', password: chosen.value });
    clearInterval(watcher);
    let checks = 0;
    let gone = 0;
    watcher = setInterval(() => {
      if (++checks > 40) clearInterval(watcher);
      // Some sites hide the form while they check the password.
      gone = visible(chosen) ? 0 : gone + 1;
      if (gone < 4) return;
      clearInterval(watcher);
      ipcRenderer.send('password-form-gone');
    }, 250);
  };
  window.addEventListener('submit', (event) => {
    const inputs = event.target instanceof Element ? [...event.target.querySelectorAll('input')] : [];
    submitted(inputs.find(isPassword) ?? inputs[0]);
  }, true);
  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted) return;
    if (menu?.count && !event.isComposing) {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      const accept = event.key === 'Enter' && menu.index >= 0;
      if (step || accept || event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (step) {
          menu.index = (menu.index + step + menu.count + (menu.index < 0 && step < 0 ? 1 : 0)) % menu.count;
          ipcRenderer.send('password-suggest-index', menu.index);
        } else if (accept) {
          ipcRenderer.send('password-suggest-accept', menu.index);
          menu = null;
        } else close();
        return;
      }
    }
    if (event.key === 'Enter' && target(event) === lastField) submitted(lastField);
  }, true);
  window.addEventListener('click', (event) => {
    if (!event.isTrusted || !lastField?.isConnected) return;
    const button = target(event) instanceof Element && target(event).closest('button, input[type=submit], input[type=image], [role=button]');
    // An icon next to the field shows the password. It does not send it.
    if (!button || (button.localName !== 'input' && !button.textContent.trim())) return;
    if (lastField.form ? button.form === lastField.form || lastField.form.contains(button) : button.getRootNode() === lastField.getRootNode()) submitted(lastField);
  }, true);
}
