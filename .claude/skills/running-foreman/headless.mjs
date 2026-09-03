#!/usr/bin/env node
// Serves Foreman's built backend module over stdio MCP so `claude -p` can run
// the role subagents against the real store with no Electron host.
//
// Server name `nimbalyst-foreman` and tool names `foreman_<tool>` match what
// the host serves — docs/archive/host-contracts/2026-09-01-ba-session-tools.md — so the
// agents' `tools:` allowlists resolve unchanged. Same store, same rubric, same
// guard. What it does NOT exercise: the panel. Chips and the modal still need
// the app or their unit tests.
//
//   node headless.mjs <workspacePath>                      # stdio MCP server
//   node headless.mjs <workspacePath> seed "<title>" "<summary>"   # create a ticket
//
// Build first: dist/backend.js is what gets loaded. See SKILL.md for the
// `claude -p` invocation.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, '../../../extension/dist/backend.js');
const { activate } = await import(backend);

const workspacePath = process.argv[2];
if (!workspacePath) {
  console.error('usage: headless.mjs <workspacePath> [seed "<title>" "<summary>"]');
  process.exit(2);
}

let descriptors = [];
const mod = await activate({
  services: {
    workspacePath,
    extensionPath: path.resolve(here, '../../../extension'),
    dataDir: path.join(workspacePath, '.foreman-data'),
    log: (level, msg) => process.stderr.write(`[${level}] ${msg}\n`),
    registerMcpTools: async (tools) => {
      descriptors = tools;
      return { registered: tools.map((t) => t.name) };
    },
  },
});

if (process.argv[3] === 'seed') {
  const [, , , , title, summary = ''] = process.argv;
  if (!title) { console.error('seed needs a title'); process.exit(2); }
  console.log(JSON.stringify(await mod.methods.create_ticket({ title, summary })));
  process.exit(0);
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  if (id === undefined) return; // a notification; nothing to answer
  try {
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: {
        protocolVersion: params?.protocolVersion ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'nimbalyst-foreman', version: '0.0.0' },
      } });
    } else if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: descriptors.map((t) => ({
        name: `foreman_${t.name}`, description: t.description, inputSchema: t.inputSchema,
      })) } });
    } else if (method === 'tools/call') {
      const name = String(params.name).replace(/^foreman_/, '');
      const fn = mod.methods[name];
      if (!fn) throw new Error(`unknown tool ${params.name}`);
      try {
        const result = await fn(params.arguments ?? {});
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } });
      } catch (err) {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(err?.message ?? err) }], isError: true } });
      }
    } else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err?.message ?? err) } });
  }
});
