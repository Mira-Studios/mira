/**
 * Runs in the page's isolated world, so it must not use anything from outside.
 * Lets the user point at an element and answers with a selector for it, or null when cancelled.
 */
export function pickElement(): Promise<string | null> {
  const page = window as Window & { miraStopPicking?: () => void };
  page.miraStopPicking?.();
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.popover = 'manual';
    host.style.cssText = 'all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;cursor:crosshair;overflow:hidden';
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;display:none;box-sizing:border-box;border:2px solid #ef4444;background:rgb(239 68 68 / .25);pointer-events:none';
    const hint = document.createElement('div');
    hint.textContent = 'Click what you want to hide. Press the up arrow to pick more, Escape to cancel.';
    hint.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);padding:8px 14px;border-radius:8px;background:#18181b;color:#fff;font:13px system-ui,sans-serif;pointer-events:none;box-shadow:0 2px 12px rgb(0 0 0 / .4)';
    root.append(box, hint);

    let chosen: Element | null = null;
    const usable = (element: Element | null) => element && element !== document.body && element !== document.documentElement ? element : null;
    const outline = () => {
      const rect = chosen?.getBoundingClientRect();
      box.style.display = rect ? 'block' : 'none';
      if (rect) Object.assign(box.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    };
    const choose = (x: number, y: number) => {
      host.style.pointerEvents = 'none';
      chosen = usable(document.elementFromPoint(x, y));
      host.style.pointerEvents = '';
      outline();
    };

    // Names with long numbers are usually made up for each visit.
    const lasting = (name: string) => /^[a-z_-][\w-]*$/i.test(name) && !/\d{3}/.test(name);
    const only = (selector: string, element: Element) => {
      const found = document.querySelectorAll(selector);
      return found.length === 1 && found[0] === element;
    };
    const selectorFor = (element: Element): string => {
      const tag = CSS.escape(element.localName);
      if (element.id && lasting(element.id) && only(`#${element.id}`, element)) return `#${element.id}`;
      const classes = [...element.classList].filter(lasting);
      for (const name of [...classes.map((item) => `.${item}`), classes.map((item) => `.${item}`).join('')]) {
        if (name && only(tag + name, element)) return tag + name;
      }
      const parent = element.parentElement;
      if (!parent) return tag;
      const place = [...parent.children].filter((item) => item.localName === element.localName).indexOf(element) + 1;
      return `${parent === document.body ? 'body' : selectorFor(parent)} > ${tag}:nth-of-type(${place})`;
    };

    const finish = (selector: string | null) => {
      delete page.miraStopPicking;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', outline, true);
      host.remove();
      resolve(selector);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish(null);
      else if (event.key === 'ArrowUp') chosen = usable(chosen?.parentElement ?? null) ?? chosen;
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
      outline();
    };
    page.miraStopPicking = () => finish(null);
    host.addEventListener('mousemove', (event) => choose(event.clientX, event.clientY));
    host.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!chosen) choose(event.clientX, event.clientY);
      if (chosen) finish(selectorFor(chosen));
    });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', outline, true);
    document.documentElement.append(host);
    // The top layer also covers the page's own dialogs.
    host.showPopover();
  });
}
