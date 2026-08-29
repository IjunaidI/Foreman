import { describe, it, expect } from 'vitest';
import manifest from '../../manifest.json';

const VALID_KEYS = new Set([
  'bg', 'bg-secondary', 'bg-tertiary', 'bg-hover', 'bg-selected', 'bg-active',
  'text', 'text-muted', 'text-faint', 'text-disabled',
  'border', 'border-focus',
  'primary', 'primary-hover',
  'link', 'link-hover',
  'success', 'warning', 'error', 'info',
]);

const HEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;
const RGBA = /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\)$/;

describe('foreman theme', () => {
  const themes = manifest.contributions.themes;

  it('contributes exactly one theme, a light one', () => {
    expect(themes).toHaveLength(1);
    expect(themes[0].id).toBe('foreman-day');
    expect(themes[0].isDark).toBe(false);
  });

  it('uses only color keys the host accepts', () => {
    for (const key of Object.keys(themes[0].colors)) {
      expect(VALID_KEYS.has(key), `unknown theme key: ${key}`).toBe(true);
    }
  });

  it('uses only color formats the host validator accepts', () => {
    for (const [key, value] of Object.entries(themes[0].colors)) {
      const ok = HEX.test(value as string) || RGBA.test(value as string);
      expect(ok, `bad color for ${key}: ${value}`).toBe(true);
    }
  });

  it('sets the job-ticket canvas and stamp accent', () => {
    expect(themes[0].colors.bg).toBe('#F2EDE3');
    expect(themes[0].colors.primary).toBe('#3B3A8F');
  });

  it('maps the three gate verdict colors', () => {
    expect(themes[0].colors.success).toBe('#2F6B4F');
    expect(themes[0].colors.warning).toBe('#B07A1E');
    expect(themes[0].colors.error).toBe('#A32D22');
  });
});
