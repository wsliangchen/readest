import { describe, expect, test } from 'vitest';

import { getPdfInkShortcut } from '@/app/reader/utils/pdfInkShortcuts';

const shortcutFor = (
  target: HTMLElement,
  key: string,
  options: Partial<KeyboardEventInit> = {},
) => {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    bubbles: true,
    ...options,
  });
  target.dispatchEvent(event);
  return getPdfInkShortcut(event);
};

describe('getPdfInkShortcut', () => {
  test('handles undo and redo from non-editable controls', () => {
    expect(shortcutFor(document.createElement('button'), 'z')).toBe('undo');
    expect(shortcutFor(document.createElement('button'), 'y')).toBe('redo');
    expect(shortcutFor(document.createElement('button'), 'Z', { shiftKey: true })).toBeNull();
  });

  test('keeps working after changing pen width or color', () => {
    const range = document.createElement('input');
    range.type = 'range';
    const color = document.createElement('input');
    color.type = 'color';

    expect(shortcutFor(range, 'z')).toBe('undo');
    expect(shortcutFor(range, 'y')).toBe('redo');
    expect(shortcutFor(color, 'z')).toBe('undo');
  });

  test('does not steal undo from text editing controls', () => {
    const text = document.createElement('input');
    text.type = 'text';
    const number = document.createElement('input');
    number.type = 'number';
    const textarea = document.createElement('textarea');

    expect(shortcutFor(text, 'z')).toBeNull();
    expect(shortcutFor(number, 'y')).toBeNull();
    expect(shortcutFor(textarea, 'z')).toBeNull();
  });

  test('ignores unsupported modifier combinations and keys', () => {
    const button = document.createElement('button');
    expect(shortcutFor(button, 'z', { altKey: true })).toBeNull();
    expect(shortcutFor(button, 'z', { metaKey: true })).toBeNull();
    expect(shortcutFor(button, 'x')).toBeNull();
  });
});
