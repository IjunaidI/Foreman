import { describe, it, expect } from 'vitest';
import { parseFrontmatter, serializeFrontmatter, FrontmatterError } from './frontmatter';

const DOC = `---
id: FM-001
stage: ba
nested:
  keep: me
---
Body text here.
`;

describe('parseFrontmatter', () => {
  it('splits frontmatter from body', () => {
    const { data, body } = parseFrontmatter<{ id: string; stage: string }>(DOC);
    expect(data.id).toBe('FM-001');
    expect(data.stage).toBe('ba');
    expect(body).toBe('Body text here.\n');
  });

  it('handles CRLF line endings', () => {
    const crlf = DOC.replace(/\n/g, '\r\n');
    const { data } = parseFrontmatter<{ id: string }>(crlf);
    expect(data.id).toBe('FM-001');
  });

  it('treats an empty frontmatter block as an empty mapping', () => {
    const { data, body } = parseFrontmatter('---\n\n---\nhi\n');
    expect(data).toEqual({});
    expect(body).toBe('hi\n');
  });

  it('throws when there is no frontmatter block', () => {
    expect(() => parseFrontmatter('just a body')).toThrow(FrontmatterError);
  });

  it('throws with the YAML reason when the block is malformed', () => {
    expect(() => parseFrontmatter('---\na: [unclosed\n---\nb\n')).toThrow(/Invalid YAML/);
  });

  it('throws when frontmatter is not a mapping', () => {
    expect(() => parseFrontmatter('---\n- one\n- two\n---\nb\n')).toThrow(/mapping/);
  });
});

describe('serializeFrontmatter', () => {
  it('round-trips without losing unknown keys', () => {
    const { data, body } = parseFrontmatter<Record<string, unknown>>(DOC);
    const out = serializeFrontmatter(data, body);
    const again = parseFrontmatter<Record<string, unknown>>(out);
    expect(again.data).toEqual(data);
    expect(again.body).toBe(body);
  });

  it('preserves a key the writer never knew about', () => {
    const { data, body } = parseFrontmatter<Record<string, unknown>>(DOC);
    (data as { stage: string }).stage = 'dev';
    const again = parseFrontmatter<Record<string, unknown>>(serializeFrontmatter(data, body));
    expect(again.data.stage).toBe('dev');
    expect(again.data.nested).toEqual({ keep: 'me' });
  });
});
