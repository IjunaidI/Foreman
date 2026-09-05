import { describe, it, expect } from 'vitest';
import { titleFrom, TITLE_MAX } from './requestTitle';

describe('titleFrom (Plan 12)', () => {
  it('takes the first sentence without its full stop', () => {
    expect(titleFrom('Also export as PDF. Same layout as markdown.')).toBe('Also export as PDF');
  });

  it('takes the first line when there is no sentence', () => {
    expect(titleFrom('Dark mode\nwith a toggle in the header')).toBe('Dark mode');
  });

  it('cuts a long sentence at a word and marks the cut', () => {
    const title = titleFrom('Add a settings page where the person can change the export folder, the file name pattern and the theme');
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX + 1);
    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toMatch(/ …$/);
  });

  it('flattens whitespace', () => {
    expect(titleFrom('  add   a\tfooter ')).toBe('add a footer');
  });
});
