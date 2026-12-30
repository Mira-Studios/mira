import { ipcMain, webContents } from 'electron';

const WIDTH = 512;
const TIMEOUT_MS = 1500;

/** Takes a small picture of a page for the card shown when pointing at its tab. Nothing is kept here. */
export function setupTabPreview() {
  ipcMain.handle('tab-preview', async (event, id: unknown): Promise<string | null> => {
    const page = typeof id === 'number' ? webContents.fromId(id) : undefined;
    if (!page || page.isDestroyed() || page.hostWebContents?.id !== event.sender.id) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A page that is frozen or still loading may never draw.
      const image = await Promise.race([
        page.capturePage(undefined, { stayHidden: true }),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT_MS); }),
      ]);
      if (!image || image.isEmpty()) return null;
      const { width } = image.getSize();
      const small = width > WIDTH ? image.resize({ width: WIDTH, quality: 'good' }) : image;
      return `data:image/jpeg;base64,${small.toJPEG(70).toString('base64')}`;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}
