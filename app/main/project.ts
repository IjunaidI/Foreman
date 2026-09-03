/**
 * Which folder Foreman is working on.
 *
 * A11 written reason for the one dialog: the app has to know which folder.
 * The command line and the environment answer first (dev, CDP, scripts), the
 * remembered choice next, and a native folder picker only when neither
 * exists — once, on first launch.
 */
import os from 'node:os';
import path from 'node:path';

function expand(p: string): string {
  const home = os.homedir();
  const expanded = p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p;
  return path.resolve(expanded);
}

export function projectFromArgs(argv: readonly string[], env: NodeJS.ProcessEnv): string | null {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project' && argv[i + 1]) return expand(argv[i + 1]);
    if (a.startsWith('--project=') && a.length > '--project='.length) return expand(a.slice('--project='.length));
  }
  if (env.FOREMAN_PROJECT) return expand(env.FOREMAN_PROJECT);
  return null;
}

export async function resolveProject(o: {
  argv: readonly string[];
  env: NodeJS.ProcessEnv;
  remembered?: string;
  isDir(p: string): Promise<boolean>;
  pick(): Promise<string | null>;
}): Promise<string | null> {
  const fromArgs = projectFromArgs(o.argv, o.env);
  if (fromArgs) return fromArgs;
  if (o.remembered && (await o.isDir(o.remembered))) return o.remembered;
  const picked = await o.pick();
  return picked ? expand(picked) : null;
}
