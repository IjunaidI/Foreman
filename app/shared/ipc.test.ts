import { describe, it, expect } from 'vitest';
import { unwrap } from './ipc';

describe('unwrap', () => {
  it('returns the value of a successful call', () => {
    expect(unwrap({ ok: true, value: 1 })).toBe(1);
  });

  it('rethrows a failed call with the store message intact', () => {
    expect(() => unwrap({ ok: false, error: 'id is required' })).toThrow('id is required');
  });
});
