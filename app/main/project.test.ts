// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { projectFromArgs, resolveProject } from './project';

describe('projectFromArgs', () => {
  it('reads --project with a space', () => {
    expect(projectFromArgs(['electron', '.', '--project', '/x'], {})).toBe('/x');
  });
  it('reads --project=path', () => {
    expect(projectFromArgs(['--project=/y'], {})).toBe('/y');
  });
  it('falls back to FOREMAN_PROJECT', () => {
    expect(projectFromArgs([], { FOREMAN_PROJECT: '/z' })).toBe('/z');
  });
  it('expands ~', () => {
    expect(projectFromArgs(['--project', '~/demo'], {})).toBe(path.join(os.homedir(), 'demo'));
  });
  it('is null with nothing to read', () => {
    expect(projectFromArgs(['--project'], {})).toBeNull();
  });
});

describe('resolveProject', () => {
  const isDir = async (p: string) => p === '/remembered';

  it('prefers the command line and never asks', async () => {
    const pick = vi.fn(async () => '/picked');
    expect(await resolveProject({ argv: ['--project', '/x'], env: {}, remembered: '/remembered', isDir, pick })).toBe('/x');
    expect(pick).not.toHaveBeenCalled();
  });

  it('uses the remembered project while it is still a directory', async () => {
    const pick = vi.fn(async () => '/picked');
    expect(await resolveProject({ argv: [], env: {}, remembered: '/remembered', isDir, pick })).toBe('/remembered');
    expect(pick).not.toHaveBeenCalled();
  });

  it('asks when the remembered project is gone', async () => {
    const pick = vi.fn(async () => '/picked');
    expect(await resolveProject({ argv: [], env: {}, remembered: '/gone', isDir, pick })).toBe('/picked');
  });

  it('returns null when the person cancels', async () => {
    expect(await resolveProject({ argv: [], env: {}, isDir, pick: async () => null })).toBeNull();
  });
});
