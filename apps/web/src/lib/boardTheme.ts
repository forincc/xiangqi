import { create } from 'zustand';

export type BoardTheme = 'wood' | 'horn' | 'jade' | 'gem';
export type BoardSurface = 'wood' | 'paper' | 'walnut' | 'celadon';

interface BoardThemeState {
  theme: BoardTheme;
  surface: BoardSurface;
  variantPieces: boolean;
  setTheme(theme: BoardTheme): void;
  setSurface(surface: BoardSurface): void;
  setVariantPieces(enabled: boolean): void;
}

function readStoredTheme(): BoardTheme {
  const stored = localStorage.getItem('xq.boardTheme');
  if (stored === 'wood' || stored === 'horn' || stored === 'jade' || stored === 'gem') {
    return stored;
  }
  return 'horn';
}

function readStoredSurface(theme: BoardTheme): BoardSurface {
  const stored = localStorage.getItem('xq.boardSurface');
  if (stored === 'wood' || stored === 'paper' || stored === 'walnut' || stored === 'celadon') {
    return stored;
  }
  return theme === 'horn' ? 'paper' : 'wood';
}

const initialTheme = readStoredTheme();

export const useBoardTheme = create<BoardThemeState>((set) => ({
  theme: initialTheme,
  surface: readStoredSurface(initialTheme),
  variantPieces: localStorage.getItem('xq.variantPieces') === '1',
  setTheme(theme) {
    localStorage.setItem('xq.boardTheme', theme);
    set({ theme });
  },
  setSurface(surface) {
    localStorage.setItem('xq.boardSurface', surface);
    set({ surface });
  },
  setVariantPieces(variantPieces) {
    localStorage.setItem('xq.variantPieces', variantPieces ? '1' : '0');
    set({ variantPieces });
  },
}));
