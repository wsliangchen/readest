import { create } from 'zustand';

interface PdfInkState {
  enabledBooks: Record<string, boolean>;
  setEnabled: (bookKey: string, enabled: boolean) => void;
}

export const usePdfInkStore = create<PdfInkState>((set) => ({
  enabledBooks: {},
  setEnabled: (bookKey, enabled) =>
    set((state) => ({
      enabledBooks: {
        ...state.enabledBooks,
        [bookKey]: enabled,
      },
    })),
}));
