import { describe, expect, test } from 'vitest';

import { resolvePdfInkPage } from '@/app/reader/utils/pdfInkPage';

describe('resolvePdfInkPage', () => {
  test('uses the fixed-layout index when primaryIndex is unavailable', () => {
    expect(resolvePdfInkPage({ fixedLayoutIndex: 4 })).toBe(4);
  });

  test('prefers the last relocated or drawn page', () => {
    expect(resolvePdfInkPage({ lastKnownPage: 7, fixedLayoutIndex: 6, primaryIndex: 5 })).toBe(7);
  });

  test('uses primaryIndex for renderers that expose it', () => {
    expect(resolvePdfInkPage({ primaryIndex: 3 })).toBe(3);
  });

  test('rejects missing and invalid page indexes', () => {
    expect(resolvePdfInkPage({})).toBeNull();
    expect(resolvePdfInkPage({ lastKnownPage: -1, fixedLayoutIndex: -1 })).toBeNull();
  });
});
