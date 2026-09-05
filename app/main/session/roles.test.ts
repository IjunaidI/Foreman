// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { ROLES, allowedTools, promptFor, DEFAULT_MODEL, mcpToolName } from './roles';
import { WITHHELD_FROM_AGENTS } from '../tools';

describe('allowedTools', () => {
  it('is BA\'s natives plus its store tools under the foreman server', () => {
    expect(allowedTools('ba')).toEqual([
      'Read', 'Grep', 'Glob',
      'mcp__foreman__list_tickets', 'mcp__foreman__get_ticket',
      'mcp__foreman__write_requirements', 'mcp__foreman__ask_question',
    ]);
  });

  it('gives Engineer the source-writing natives and its notes tool', () => {
    expect(allowedTools('engineer')).toEqual([
      'Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash',
      'mcp__foreman__list_tickets', 'mcp__foreman__get_ticket', 'mcp__foreman__write_impl_notes',
    ]);
  });

  it('gives QA Write and Bash but never Edit', () => {
    expect(allowedTools('qa')).toEqual([
      'Read', 'Grep', 'Glob', 'Write', 'Bash',
      'mcp__foreman__list_tickets', 'mcp__foreman__get_ticket', 'mcp__foreman__write_test_report',
    ]);
    expect(allowedTools('qa')).not.toContain('Edit');
  });

  it('never grants a withheld tool to any role', () => {
    for (const role of ['ba', 'engineer', 'qa'] as const) {
      for (const withheld of WITHHELD_FROM_AGENTS) {
        expect(allowedTools(role).find((t) => t === withheld || t.endsWith(`__${withheld}`))).toBeUndefined();
      }
    }
  });

  it('keeps BA off source and Engineer and QA off each other\'s records', () => {
    expect(allowedTools('ba')).not.toContain('Write');
    expect(allowedTools('ba')).not.toContain('Edit');
    expect(allowedTools('ba')).not.toContain('Bash');
    expect(allowedTools('engineer').join()).not.toContain('write_test_report');
    expect(allowedTools('qa').join()).not.toContain('write_impl_notes');
  });

  it('names a model for every role, one value today', () => {
    for (const spec of Object.values(ROLES)) {
      expect(spec.model).toBeTruthy();
      expect(spec.model).toBe(DEFAULT_MODEL);
    }
  });

  it('builds the CLI tool name the way the SDK does', () => {
    expect(mcpToolName('get_ticket')).toBe('mcp__foreman__get_ticket');
  });
});

describe('promptFor', () => {
  it('starts each role with its verb', () => {
    expect(promptFor('ba', 'FM-001')).toBe('Write requirements for Foreman ticket FM-001.');
    expect(promptFor('engineer', 'FM-001')).toBe('Implement Foreman ticket FM-001.');
    expect(promptFor('qa', 'FM-001')).toBe('Test Foreman ticket FM-001.');
  });

  it('names the QA failure on an Engineer re-run', () => {
    expect(promptFor('engineer', 'FM-003', { attempt: 1, limit: 3 }))
      .toBe('QA failed Foreman ticket FM-003 on attempt 1 of 3. Fix it.');
  });

  it('never asks for a subagent — the role is the session', () => {
    for (const role of ['ba', 'engineer', 'qa'] as const) {
      expect(promptFor(role, 'FM-001')).not.toMatch(/subagent/i);
      expect(promptFor(role, 'FM-001', { attempt: 2, limit: 3 })).not.toMatch(/subagent/i);
    }
  });
});

describe('promptFor and the worktree (Plan 8b)', () => {
  const wt = '/x/.foreman-worktrees/app/FM-001';

  it('tells Engineer and QA where they work when the store gave them a worktree', () => {
    expect(promptFor('engineer', 'FM-001', { worktree: wt }))
      .toBe(`Implement Foreman ticket FM-001. Your working directory is the ticket's worktree at ${wt}. Work only inside it.`);
    expect(promptFor('qa', 'FM-001', { worktree: wt })).toContain(`worktree at ${wt}. Work only inside it.`);
  });

  it('tells a re-run Engineer the same', () => {
    expect(promptFor('engineer', 'FM-001', { attempt: 1, limit: 3, worktree: wt }))
      .toBe(`QA failed Foreman ticket FM-001 on attempt 1 of 3. Fix it. Your working directory is the ticket's worktree at ${wt}. Work only inside it.`);
  });

  it('says nothing about a worktree to BA, or when the store gave none', () => {
    expect(promptFor('ba', 'FM-001', { worktree: wt })).toBe('Write requirements for Foreman ticket FM-001.');
    expect(promptFor('engineer', 'FM-001')).not.toContain('worktree');
  });
});

describe('promptFor and a sync conflict (Plan 9)', () => {
  it('tells Engineer main moved, names the files, and asks for notes', () => {
    const p = promptFor('engineer', 'FM-003', { task: 'resolve', files: ['index.html', 'src/app.js'], worktree: '/w' });
    expect(p).toBe("Main moved under Foreman ticket FM-003 and merging it into the ticket's branch left conflicts in index.html, src/app.js. Resolve them so every acceptance criterion still holds, run the project's checks, then write your notes. Your working directory is the ticket's worktree at /w. Work only inside it.");
  });

  it('wins over the retry form, and applies to Engineer only', () => {
    expect(promptFor('engineer', 'FM-003', { task: 'resolve', attempt: 1, limit: 3 })).toContain('Main moved');
    expect(promptFor('qa', 'FM-003', { task: 'resolve' })).toBe('Test Foreman ticket FM-003.');
  });
});

describe('promptFor and the chat (Plan 12)', () => {
  it('tells BA the person wrote, and to read the chat first', () => {
    expect(promptFor('ba', 'FM-002', { task: 'reply' }))
      .toBe('The person wrote on Foreman ticket FM-002. Read the chat, revise the requirements, and answer them in the reply field of write_requirements.');
  });

  it('means nothing to the other roles', () => {
    expect(promptFor('engineer', 'FM-002', { task: 'reply' })).toBe('Implement Foreman ticket FM-002.');
    expect(promptFor('qa', 'FM-002', { task: 'reply' })).toBe('Test Foreman ticket FM-002.');
  });
});
