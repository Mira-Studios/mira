// Build the renderer before running this isolated Electron flow test.
import { startMira } from './miraApp.ts';

const mira = await startMira('history-search');
const { until, evaluate, invoke } = mira;
const box = `document.querySelector('input[aria-label="Search history"]')`;
const listed = () => evaluate<string>(`[...document.querySelectorAll('[aria-label^="Delete history entry for "]')]
  .map(button => button.getAttribute('aria-label').slice(25)).join()`);
const search = (text: string) => evaluate(`(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(${box}, ${JSON.stringify(text)});
  ${box}.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);

try {
  await invoke('history-add', [{ url: 'https://food.example/bread', title: 'Banana bread' }]);
  await invoke('history-add', [{ url: 'https://news.example/', title: 'Morning news' }]);
  await mira.open('mira://History');
  await until(async () => await listed() === 'Morning news,Banana bread', 'History page lists visits');
  await search('BREAD food');
  await until(async () => await listed() === 'Banana bread', 'Search narrows the list');
  await search('nothing like this');
  await until(() => evaluate<boolean>(`document.body.innerText.includes('No history matches')`), 'An empty result is explained');
  await evaluate(`${box}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  await until(async () => await listed() === 'Morning news,Banana bread', 'Escape clears the search');
  console.log('PASS: history search');
} finally {
  await mira.quit();
}
