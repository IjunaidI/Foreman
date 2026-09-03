import { describe, it, expect } from 'vitest';
import { summarise, eventsFromAssistant } from './runLog';

const WS = '/Users/x/Documents/GitHub/notes-app';

describe('summarise', () => {
  it('speaks in sentences with workspace-relative paths', () => {
    expect(summarise('Read', { file_path: `${WS}/src/sidebar.js` }, WS)).toBe('Reading src/sidebar.js');
    expect(summarise('Edit', { file_path: `${WS}/README.md` }, WS)).toBe('Editing README.md');
    expect(summarise('Write', { file_path: `${WS}/src/search.js` }, WS)).toBe('Writing src/search.js');
    expect(summarise('Glob', { pattern: '**/*.test.js' }, WS)).toBe('Looking for **/*.test.js');
    expect(summarise('Grep', { pattern: 'renderSidebar' }, WS)).toBe('Searching for "renderSidebar"');
  });

  it("uses a shell command's description when it has one, else the command", () => {
    expect(summarise('Bash', { command: 'npm test', description: 'Run the tests' }, WS)).toBe('Run the tests');
    expect(summarise('Bash', { command: 'git diff README.md' }, WS)).toBe('Running git diff README.md');
    expect(summarise('Bash', { command: 'x'.repeat(100) }, WS)).toBe(`Running ${'x'.repeat(60)}…`);
  });

  it('names what a Foreman tool does', () => {
    expect(summarise('mcp__foreman__get_ticket', { id: 'FM-1' }, WS)).toBe('Reading the ticket');
    expect(summarise('mcp__foreman__write_requirements', {}, WS)).toBe('Recording the requirements');
    expect(summarise('mcp__foreman__write_impl_notes', {}, WS)).toBe('Recording what was built');
    expect(summarise('mcp__foreman__write_test_report', {}, WS)).toBe('Recording the test results');
    expect(summarise('mcp__foreman__ask_question', {}, WS)).toBe('Asking you a question');
  });

  it('names the role a task is handed to', () => {
    expect(summarise('Task', { subagent_type: 'foreman:engineer' }, WS)).toBe('Handing to Engineer');
    expect(summarise('Agent', { subagent_type: 'foreman:qa' }, WS)).toBe('Handing to QA');
  });

  it('falls back to the tool name for one it does not know', () => {
    expect(summarise('WebFetch', { url: 'x' }, WS)).toBe('WebFetch');
  });

  // Seen live: a non-technical reader was shown `ToolSearch` and
  // `mcp__nimbalyst__update_session_meta`. Plumbing is hidden; another
  // server's tool is read as words.
  it('hides plumbing and reads an unknown MCP tool as words', () => {
    expect(summarise('ToolSearch', { query: 'x' }, WS)).toBeNull();
    expect(summarise('mcp__nimbalyst__update_session_meta', {}, WS)).toBe('Update session meta');
  });
});

const AT = '2026-09-02T10:00:00.000Z';

describe('eventsFromAssistant', () => {
  it('turns tool calls and text in one message into events, in order', () => {
    const events = eventsFromAssistant({
      content: [
        { type: 'tool_use', name: 'ToolSearch', input: { query: 'select:x' } },
        { type: 'text', text: 'Reading the ticket first.\nThen the code.' },
        { type: 'tool_use', name: 'Edit', input: { file_path: `${WS}/README.md` } },
        { type: 'thinking' },
      ],
    }, AT, WS);
    expect(events).toEqual([
      { at: AT, kind: 'text', summary: 'Reading the ticket first.' },
      { at: AT, kind: 'tool', summary: 'Editing README.md' },
    ]);
  });

  it('skips empty text and caps a line at 120 characters', () => {
    const events = eventsFromAssistant({
      content: [{ type: 'text', text: '   ' }, { type: 'text', text: 'y'.repeat(200) }],
    }, AT, WS);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe(`${'y'.repeat(120)}…`);
  });

  it('names a store tool by what it does', () => {
    expect(eventsFromAssistant({ content: [{ type: 'tool_use', name: 'mcp__foreman__write_impl_notes', input: {} }] }, AT, WS))
      .toEqual([{ at: AT, kind: 'tool', summary: 'Recording what was built' }]);
  });
});
