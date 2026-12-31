import path from 'node:path';

/** `folder` is null for the system's own downloads folder. */
export interface DownloadSettings { ask: boolean; folder: string | null }

export function normalizeDownloadSettings(value: unknown): DownloadSettings {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    ask: data.ask !== false,
    folder: typeof data.folder === 'string' && path.isAbsolute(data.folder) ? data.folder : null,
  };
}

/** Never overwrites: a taken name gets a number, before all of its extensions such as `.tar.gz`. */
export function freeDownloadPath(folder: string, name: string, taken: (file: string) => boolean): string {
  const safe = path.basename(name) || 'download';
  const split = /^(.+?)((?:\.tar)?\.[^.\s]{1,10})$/.exec(safe);
  const [stem, extension] = split ? [split[1], split[2]] : [safe, ''];
  let file = path.join(folder, safe);
  for (let number = 1; taken(file); number++) file = path.join(folder, `${stem} (${number})${extension}`);
  return file;
}
