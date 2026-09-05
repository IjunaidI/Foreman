import { describe, it, expect } from 'vitest';
import { composerMode } from './ChatSection';

describe('composerMode (Plan 12)', () => {
  it('follows the design\'s table', () => {
    expect(composerMode('intake', 0)).toBe('more');
    expect(composerMode('ba', 0)).toBe('more');
    expect(composerMode('ba', 2)).toBe('reply');
    expect(composerMode('dev', 0)).toBe('change');
    expect(composerMode('qa', 1)).toBe('change');
    expect(composerMode('review', 0)).toBe('new-request');
    expect(composerMode('shipped', 0)).toBe('new-request');
  });
});
