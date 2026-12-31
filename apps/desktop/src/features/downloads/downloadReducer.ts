import type { DownloadItem } from './types';

export type DownloadState = DownloadItem[];
export type DownloadAction =
  | { type: 'ADD'; payload: DownloadItem }
  | { type: 'PROGRESS'; payload: { id: string; receivedBytes: number; totalBytes: number } }
  | { type: 'DONE'; payload: { id: string; savePath: string } }
  | { type: 'ERROR'; payload: { id: string; error: string } }
  | { type: 'CANCEL'; payload: { id: string } }
  | { type: 'CLEAR' };

export function downloadReducer(state: DownloadState, action: DownloadAction): DownloadState {
  switch (action.type) {
    case 'ADD': {
      const existingIdx = state.findIndex((d) => d.id === action.payload.id);
      if (existingIdx !== -1) {
        const next = [...state];
        next[existingIdx] = { ...next[existingIdx], ...action.payload };
        return next;
      }
      return [...state, action.payload];
    }
    case 'PROGRESS':
      return state.map((d) =>
        d.id === action.payload.id
          ? {
              ...d,
              receivedBytes: action.payload.receivedBytes,
              totalBytes: action.payload.totalBytes,
              status: 'in-progress',
              // A resumed download is no longer interrupted.
              error: undefined,
              endedAt: undefined,
            }
          : d,
      );
    case 'DONE':
      return state.map((d) =>
        d.id === action.payload.id
          ? { ...d, status: 'completed', savePath: action.payload.savePath, endedAt: Date.now() }
          : d,
      );
    case 'ERROR':
      return state.map((d) =>
        d.id === action.payload.id
          ? action.payload.error === 'cancelled'
            ? { ...d, status: 'canceled', error: undefined, endedAt: Date.now() }
            : { ...d, status: 'error', error: action.payload.error, endedAt: Date.now() }
          : d,
      );
    case 'CANCEL':
      return state.map((d) =>
        d.id === action.payload.id ? { ...d, status: 'canceled', endedAt: Date.now() } : d,
      );
    case 'CLEAR':
      return [];
    default:
      return state;
  }
}
