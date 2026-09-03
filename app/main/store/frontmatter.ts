import { parse, stringify } from 'yaml';

export interface Parsed<T> {
  data: T;
  body: string;
}

/** Raised for any frontmatter a ticket cannot be built from. Carries a reason a human can act on. */
export class FrontmatterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrontmatterError';
  }
}

// The closing fence is a whole line. The earlier form accepted `---` anywhere,
// so QA evidence quoting a diff stat (`+++---, 187 insertions`) ended the
// frontmatter mid-string and a passed ticket rendered as unreadable — found on
// the first unattended run, 2026-09-03.
const FENCE = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function parseFrontmatter<T = Record<string, unknown>>(src: string): Parsed<T> {
  const match = FENCE.exec(src);
  if (!match) throw new FrontmatterError('No YAML frontmatter block found');

  let data: unknown;
  try {
    data = parse(match[1] ?? '') ?? {};
  } catch (err) {
    throw new FrontmatterError(`Invalid YAML: ${(err as Error).message}`);
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new FrontmatterError('Frontmatter must be a YAML mapping');
  }

  return { data: data as T, body: src.slice(match[0].length) };
}

export function serializeFrontmatter(data: unknown, body: string): string {
  return `---\n${stringify(data)}---\n${body}`;
}
