export type PdfInkShortcut = 'undo' | 'redo';

const TEXT_INPUT_TYPES = new Set(['email', 'number', 'password', 'search', 'tel', 'text', 'url']);

const isTextEditingTarget = (target: EventTarget | null): boolean => {
  const element = target as HTMLElement | null;
  if (!element?.tagName) return false;
  if (element.isContentEditable) return true;
  if (element.tagName === 'TEXTAREA') return true;
  if (element.tagName !== 'INPUT') return false;

  const input = element as HTMLInputElement;
  return TEXT_INPUT_TYPES.has(input.type.toLowerCase());
};

export const getPdfInkShortcut = (event: KeyboardEvent): PdfInkShortcut | null => {
  if (!event.ctrlKey || event.altKey || event.metaKey || isTextEditingTarget(event.target)) {
    return null;
  }

  const key = event.key.toLowerCase();
  if (key === 'y') return 'redo';
  if (key === 'z' && !event.shiftKey) return 'undo';
  return null;
};
