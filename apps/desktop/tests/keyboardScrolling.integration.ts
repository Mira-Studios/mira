// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { startMira } from './miraApp.ts';

const mira = await startMira('keyboard');
try {
  const pressed = await mira.evaluate<Record<string, boolean>>(`(() => {
    const press = (target, key) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const input = document.querySelector('.address-input');
    return { home: press(input, 'Home'), end: press(input, 'End'), button: press(document.querySelector('.tab-new-tab-btn'), ' ') };
  })()`);
  assert.deepEqual(pressed, { home: false, end: false, button: false }, 'Focused controls keep their own keys');
  await mira.open('mira://Settings');
  await mira.until(() => mira.evaluate<boolean>(`(() => {
    const page = document.querySelector('.internal-page-scroll[data-active-page]');
    return !!page && page.scrollHeight > page.clientHeight + 200;
  })()`), 'Settings opens');
  const scrolled = await mira.evaluate<number[]>(`(() => {
    const page = document.querySelector('.internal-page-scroll[data-active-page]');
    const press = key => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); return page.scrollTop; };
    return [press('ArrowDown'), press('PageDown'), press('Home')];
  })()`);
  assert.ok(scrolled[0] > 0 && scrolled[1] > scrolled[0] && scrolled[2] === 0, `Built-in pages scroll with the keyboard: ${scrolled}`);
  console.log('PASS: keyboard scrolling');
} finally {
  await mira.quit();
}
