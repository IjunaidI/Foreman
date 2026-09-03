// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { Feed, FEED_LIMIT } from './feed';

const ev = (n: number) => ({ at: `t${n}`, kind: 'tool' as const, summary: `event ${n}` });

describe('Feed', () => {
  it('is empty for a ticket that never ran', () => {
    expect(new Feed().read('FM-001')).toEqual({ role: null, running: false, events: [] });
  });

  it('reports running between start and end, and keeps the events after', () => {
    const f = new Feed();
    f.start('FM-001', 'ba');
    f.push('FM-001', ev(1));
    expect(f.read('FM-001')).toEqual({ role: 'ba', running: true, events: [ev(1)] });
    f.end('FM-001');
    expect(f.read('FM-001')).toEqual({ role: 'ba', running: false, events: [ev(1)] });
  });

  it('keeps only the last FEED_LIMIT events', () => {
    const f = new Feed();
    f.start('FM-001', 'engineer');
    for (let i = 1; i <= FEED_LIMIT + 10; i++) f.push('FM-001', ev(i));
    const { events } = f.read('FM-001');
    expect(events).toHaveLength(FEED_LIMIT);
    expect(events[0]).toEqual(ev(11));
  });

  it('rotates on a second start, so the feed shows the new run', () => {
    const f = new Feed();
    f.start('FM-001', 'engineer');
    f.push('FM-001', ev(1));
    f.end('FM-001');
    f.start('FM-001', 'qa');
    expect(f.read('FM-001')).toEqual({ role: 'qa', running: true, events: [] });
  });

  it('ignores a push for a ticket with no run in flight', () => {
    const f = new Feed();
    f.push('FM-001', ev(1));
    expect(f.read('FM-001').events).toEqual([]);
  });
});
