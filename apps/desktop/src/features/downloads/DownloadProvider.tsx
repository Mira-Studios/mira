import React, { createContext, useContext, useEffect, useReducer } from 'react';
import { electron } from '../../electronBridge';
import type { DownloadItem } from './types';
import { downloadReducer, isActiveDownload } from './downloadReducer';

type IpcRendererEvent = unknown;

interface DownloadStartPayload {
  id: string;
  url: string;
  filename: string;
  totalBytes: number;
}

interface DownloadProgressPayload {
  id: string;
  receivedBytes: number;
  totalBytes: number;
  paused?: boolean;
}

interface DownloadDonePayload {
  id: string;
  savePath: string;
}

interface DownloadErrorPayload {
  id: string;
  error: string;
  canResume?: boolean;
}

const DownloadContext = createContext<{
  downloads: DownloadItem[];
  cancel: (id: string) => void;
  setPaused: (id: string, paused: boolean) => void;
  clear: () => void;
  openFolder: (path: string) => void;
  openFile: (path: string) => void;
} | null>(null);

/**
 * Returns the active download context.
 */
export const useDownloads = () => {
  const ctx = useContext(DownloadContext);
  if (!ctx) throw new Error('useDownloads must be used within DownloadProvider');
  return ctx;
};

/**
 * Subscribes to download IPC events and exposes download state/actions to descendants.
 */
export default function DownloadProvider({ children }: { children: React.ReactNode }) {
  const [downloads, dispatch] = useReducer(downloadReducer, []);

  useEffect(() => {
    if (!electron?.ipcRenderer) {
      console.warn('electron ipcRenderer bridge not available');
      return;
    }

    const { ipcRenderer } = electron;

    const onStart = (_: IpcRendererEvent, data: DownloadStartPayload) => {
      const item: DownloadItem = {
        ...data,
        receivedBytes: 0,
        status: 'pending',
        startedAt: Date.now(),
      };
      dispatch({ type: 'ADD', payload: item });
    };

    const onProgress = (_: IpcRendererEvent, data: DownloadProgressPayload) => {
      dispatch({ type: 'PROGRESS', payload: data });
    };

    const onDone = (_: IpcRendererEvent, data: DownloadDonePayload) => {
      dispatch({ type: 'DONE', payload: data });
    };

    const onError = (_: IpcRendererEvent, data: DownloadErrorPayload) => {
      dispatch({ type: 'ERROR', payload: data });
    };

    ipcRenderer.on('download-start', onStart);
    ipcRenderer.on('download-progress', onProgress);
    ipcRenderer.on('download-done', onDone);
    ipcRenderer.on('download-error', onError);

    return () => {
      ipcRenderer.off('download-start', onStart);
      ipcRenderer.off('download-progress', onProgress);
      ipcRenderer.off('download-done', onDone);
      ipcRenderer.off('download-error', onError);
    };
  }, []);

  const cancel = (id: string) => {
    electron?.ipcRenderer?.invoke('download-cancel', id);
    dispatch({ type: 'CANCEL', payload: { id } });
  };

  // The main process reports the new state, so the list never shows a pause that failed.
  const setPaused = (id: string, paused: boolean) => {
    void electron?.ipcRenderer?.invoke('download-set-paused', id, paused).catch(() => undefined);
  };

  const clear = () => {
    for (const item of downloads) {
      if (isActiveDownload(item) || item.canResume) {
        electron?.ipcRenderer?.invoke('download-cancel', item.id).catch(() => undefined);
      }
    }
    dispatch({ type: 'CLEAR' });
  };

  const openFolder = (savePath: string) => {
    electron?.ipcRenderer?.invoke('download-open', savePath);
  };

  const openFile = (savePath: string) => {
    electron?.ipcRenderer?.invoke('download-open-file', savePath);
  };

  return (
    <DownloadContext.Provider value={{ downloads, cancel, setPaused, clear, openFolder, openFile }}>
      {children}
    </DownloadContext.Provider>
  );
}
