# Foreman Shell and Brand Layer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up `com.foreman` as a private Nimbalyst extension whose fullscreen pipeline board reads unmistakably as Foreman — its own palette, typography, structure, and voice — rendering the five pipeline stages with typed chips and stamped gate verdicts.

**Architecture:** A single extension package linked into a local Nimbalyst checkout at `packages/extensions/foreman`, which puts it in the built-in trust domain so its backend module is auto-granted in dev. Foreman declares the host contract it consumes as a local type shim rather than importing the unpublished `@nimbalyst/extension-sdk` at test time, so the repo tests standalone and the shim becomes the seam if Foreman ever escalates to its own app. Brand identity lands on two layers: a `contributions.themes` block that recolors the whole host including the OS title bar, and panel-scoped CSS that carries the typography the theme system cannot reach.

**Tech Stack:** TypeScript, React 19, Vite 7, Vitest 4, @testing-library/react, CSS custom properties. No runtime dependencies beyond React.

**Spec:** `docs/spec/foreman-rev2.md` — read it first, especially amendments A5 (what the panel owns), A6 (20 color keys, no typography), A8 (dev loop and trust domain), and A9 (extension contracts).

## Global Constraints

- Never set `ANTHROPIC_API_KEY` anywhere — not in code, config, `.env`, test fixtures, or shell.
- The board panel MUST declare `aiSupported: false`. Setting it true makes the host force its own 400px `ChatSidebar` inside Foreman's region (spec A5).
- Theme overrides may use ONLY these 20 keys: `bg, bg-secondary, bg-tertiary, bg-hover, bg-selected, bg-active, text, text-muted, text-faint, text-disabled, border, border-focus, primary, primary-hover, link, link-hover, success, warning, error, info`. Any other key is silently dropped by the host.
- No reach-out CSS. Every Foreman selector must be scoped under `.foreman-root`. Styling host chrome outside the panel is forbidden — it breaks on upstream refactors and destroys the escalation path.
- All pipeline logic stays out of components. UI reads from and writes to plain data structures so it ports unchanged at escalation.
- Extension id is exactly `com.foreman`. Panel id is exactly `board`, making the full panel id `com.foreman.board`.
- Bundled fonts must be OFL-licensed and recorded in `NOTICE`.
- Copy rule: interface voice is a site foreman's — plain, declarative, no exclamation marks, no apologies. Actions name what happens ("Approve design", not "Submit"). An action keeps its name through the whole flow.

---

## Design System (derived, not decorative)

Foreman is named for the person who runs a crew and stamps work as it passes
inspection. Every visual decision below comes from that world: job tickets,
ruled forms, and stamped verdicts. Do not substitute a generic kanban aesthetic.

**Palette — "job ticket".** Named values; use these hexes exactly.

| Token | Hex | Role |
|---|---|---|
| `ink` | `#241F1A` | warm near-black, primary text |
| `manila` | `#F2EDE3` | ticket stock, app canvas |
| `kraft` | `#E8E1D4` | deeper stock, chrome and headers |
| `well` | `#DDD4C4` | column wells |
| `rule` | `#C9BFAC` | ruled lines, borders |
| `stamp` | `#3B3A8F` | stamp-pad indigo, primary accent |
| `approved` | `#2F6B4F` | PASS |
| `concerns` | `#B07A1E` | CONCERNS |
| `failed` | `#A32D22` | FAIL |

The accent is stamp-pad indigo, deliberately not terracotta. Cream-plus-serif-plus-terracotta is the generic house style; the indigo comes from the subject (stamp pad ink is classically violet-blue) and keeps the palette Foreman's own.

**Type.** Two families, three roles.

- Display and body: **Zilla Slab** — a slab serif with a utilitarian records lineage, not an editorial Didone.
- Utility and data: **IBM Plex Mono** — chip labels, retry counts, ticket ids, timestamps. Carries the typed-form quality.

Fallback stacks must be set from Task 4 so the board is legible before fonts land in Task 6.

**Structure.** The two human gates are rendered as **vertical thresholds between columns**, not as chips inside them. This is structurally true: the design gate sits between BA and Dev, the verdict gate between QA and Review. A ticket must be stamped through a threshold to continue.

**Signature.** The **gate stamp**: a rotated, slightly imperfect stamped verdict block. It is the one memorable element. Everything around it stays quiet — flat fills, hairline rules, no shadows, no gradients.

**Numbering.** Retry chips read `RETRY 2/3`. Numbering is used only here, because retries genuinely are a counted sequence. Do not number stages.

```
┌ FOREMAN ─────────────────────────────────────────────────────────────────┐
│  INTAKE        BA      ║ DESIGN ║     DEV         QA     ║ VERDICT ║ REVIEW│
│  ──────      ──────    ║  GATE  ║   ──────      ──────   ║  GATE   ║ ──────│
│  ┌────────┐  ┌────────┐║        ║  ┌────────┐  ┌────────┐║         ║      │
│  │FM-004  │  │FM-002  │║   ▣    ║  │FM-001  │  │FM-003  │║  ╱PASS╱ ║      │
│  │Rename  │  │Export  │║ awaits ║  │Session │  │Retry   │║         ║      │
│  │        │  │ REQ    │║  you   ║  │ NOTES  │  │ 2/3    │║         ║      │
│  └────────┘  └────────┘║        ║  └────────┘  └────────┘║         ║      │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## File Structure

```
Foreman/                              # this repo, source of truth, closed-source
  NOTICE                              # Nimbalyst MIT + bundled font OFL notices
  package.json                        # standalone test/build scripts
  vitest.config.ts                    # standalone test runner, jsdom
  tsconfig.json
  docs/spec/foreman-rev2.md           # the spec (already written)
  docs/superpowers/plans/             # this plan
  extension/                          # linked into nimbalyst packages/extensions/foreman
    manifest.json                     # id, panel, theme contributions
    package.json                      # vite build only
    vite.config.ts
    src/
      index.tsx                       # activate/deactivate/panels exports
      host.d.ts                       # local declaration of the host contract we consume
      board/
        types.ts                      # StageId, GateId, GateVerdict, Chip, Ticket
        stages.ts                     # STAGES, GATES, ordering, gate lookup
        transitions.ts                # canAdvance, retryExhausted — pure, tested
        BoardPanel.tsx                # the fullscreen root
        StageColumn.tsx               # one stage column
        GateThreshold.tsx             # the between-columns gate
        TicketCard.tsx                # the job ticket
        GateStamp.tsx                 # the signature stamped verdict
        Chip.tsx                      # typed chips
      styles/
        tokens.css                    # Foreman's own non-color tokens, scoped
        board.css                     # board layout and components, scoped
```

Files that change together live together: everything board-shaped is under `board/`. `types.ts`, `stages.ts`, and `transitions.ts` are pure and carry the whole domain — they port unchanged at escalation, which is why no component may hold pipeline logic.

---

### Task 1: Repo scaffold and a loading extension

Proves the entire dev loop before any real code exists: the extension builds, links into Nimbalyst, appears in the gutter, and renders. If this loop does not work, nothing after it matters.

**Files:**
- Create: `package.json`, `vitest.config.ts`, `tsconfig.json`, `NOTICE`, `.gitignore`
- Create: `extension/manifest.json`, `extension/package.json`, `extension/vite.config.ts`, `extension/tsconfig.json`
- Create: `extension/src/index.tsx`, `extension/src/host.d.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `ForemanPanelProps { host: ForemanHost }` from `host.d.ts`; the module exports `activate()`, `deactivate()`, `panels` consumed by the host.

- [ ] **Step 1: Clone Nimbalyst as the development host**

Foreman needs a real Nimbalyst checkout to run inside. Full clone, not shallow — it must build.

```bash
cd ~/Documents/GitHub
git clone https://github.com/nimbalyst/nimbalyst.git nimbalyst
cd nimbalyst && node -v   # must be >=24 per root package.json engines
npm install
```

Expected: install completes. Node below 24 will fail — install Node 24 first if so.

- [ ] **Step 2: Write the Foreman repo root files**

`package.json`:

```json
{
  "name": "foreman",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest",
    "test:run": "vitest --run",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.9.1",
    "@testing-library/react": "^16.3.2",
    "@types/react": "^19.2.17",
    "@types/react-dom": "^19.2.3",
    "@vitejs/plugin-react": "^5.1.2",
    "jsdom": "^26.1.0",
    "react": "^19.2.7",
    "react-dom": "^19.2.7",
    "typescript": "^5.5.0",
    "vitest": "4.1.8"
  }
}
```

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['extension/src/**/*.test.{ts,tsx}'],
  },
});
```

`vitest.setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "skipLibCheck": true,
    "types": ["vitest/globals"]
  },
  "include": ["extension/src"]
}
```

`.gitignore`:

```
node_modules/
dist/
*.log
```

`NOTICE`:

```
Foreman incorporates and interoperates with software from third parties.

--------------------------------------------------------------------------
Nimbalyst (https://github.com/nimbalyst/nimbalyst)
--------------------------------------------------------------------------
MIT License

Copyright (c) 2024-2026 Nimbalyst Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Then install:

```bash
cd ~/Documents/GitHub/Foreman && npm install
```

- [ ] **Step 3: Write the host contract shim**

Foreman declares the slice of the host API it uses. This keeps the repo testable without a Nimbalyst checkout and becomes the seam at escalation. Only add members here as they are actually consumed.

`extension/src/host.d.ts`:

```ts
/**
 * The slice of the Nimbalyst extension host contract Foreman consumes.
 * Mirrors PanelHost from @nimbalyst/extension-sdk. Declared locally so this
 * repo builds and tests without the unpublished SDK present, and so the
 * dependency is an interface Foreman owns rather than a package it imports.
 */
export interface ForemanStorage {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
}

export interface ForemanHost {
  readonly panelId: string;
  readonly extensionId: string;
  readonly theme: string;
  readonly workspacePath: string;
  readonly storage: ForemanStorage;
  onThemeChanged(callback: (theme: string) => void): () => void;
  openFile(path: string): void;
  close(): void;
}

export interface ForemanPanelProps {
  host: ForemanHost;
}
```

- [ ] **Step 4: Write the extension manifest**

Note `aiSupported: false` — this is the constraint that keeps the full panel width. The `themes` block is filled in properly in Task 2; this stub only proves loading.

`extension/manifest.json`:

```json
{
  "id": "com.foreman",
  "name": "Foreman",
  "version": "0.1.0",
  "description": "Gated BA to Engineer to QA pipeline for Claude Code sessions.",
  "author": "Foreman",
  "main": "dist/index.js",
  "styles": "dist/index.css",
  "apiVersion": "1.0.0",
  "defaultEnabled": true,
  "permissions": {
    "filesystem": true,
    "ai": true
  },
  "contributions": {
    "panels": [
      {
        "id": "board",
        "title": "Foreman",
        "icon": "engineering",
        "placement": "fullscreen",
        "aiSupported": false,
        "order": 10,
        "tooltip": "Run work through the BA, Dev, and QA pipeline with human gates."
      }
    ]
  }
}
```

- [ ] **Step 5: Write the extension build files**

`extension/package.json`:

```json
{
  "name": "@foreman/extension",
  "version": "0.1.0",
  "description": "Foreman pipeline extension for Nimbalyst",
  "main": "dist/index.js",
  "type": "module",
  "scripts": {
    "build": "vite build",
    "dev": "vite build --watch",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@nimbalyst/extension-sdk": "*",
    "@types/react": "^19.2.17",
    "@types/react-dom": "^19.2.3",
    "@vitejs/plugin-react": "^5.1.2",
    "typescript": "^5.0.0",
    "vite": "^7.1.12"
  },
  "peerDependencies": {
    "react": "^18.2.0 || ^19.0.0",
    "react-dom": "^18.2.0 || ^19.0.0"
  }
}
```

`extension/vite.config.ts`:

```ts
import react from '@vitejs/plugin-react';
import { createExtensionConfig, mergeExtensionConfig } from '@nimbalyst/extension-sdk/vite';

const baseConfig = createExtensionConfig({
  entry: './src/index.tsx',
  plugins: [react({ jsxRuntime: 'automatic', jsxImportSource: 'react' })],
  sourcemap: false,
});

export default mergeExtensionConfig(baseConfig, {
  build: {
    // Inline bundled fonts as data URIs so the extension ships one CSS file
    // with no external asset paths to resolve. Raised in Task 6.
    assetsInlineLimit: 1024 * 1024,
  },
});
```

`extension/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

- [ ] **Step 6: Write a placeholder panel that proves rendering**

`extension/src/index.tsx`:

```tsx
import type { ForemanPanelProps } from './host';

function BoardPanel({ host }: ForemanPanelProps) {
  return (
    <div className="foreman-root">
      <p>Foreman is linked. Workspace: {host.workspacePath}</p>
    </div>
  );
}

export async function activate() {}

export async function deactivate() {}

export const panels = {
  board: { component: BoardPanel },
};
```

- [ ] **Step 7: Link Foreman into the Nimbalyst checkout**

Linking into `packages/extensions/` puts Foreman in the built-in trust domain, so its backend module is auto-granted with no consent prompt (spec A8).

```bash
ln -s ~/Documents/GitHub/Foreman/extension ~/Documents/GitHub/nimbalyst/packages/extensions/foreman
ls -la ~/Documents/GitHub/nimbalyst/packages/extensions/foreman
```

Expected: the symlink resolves and lists Foreman's `manifest.json`.

- [ ] **Step 8: Build the extension and verify it loads**

```bash
cd ~/Documents/GitHub/nimbalyst && npm install
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
ls dist/
```

Expected: `dist/index.js` exists.

If `npm install` at the Nimbalyst root does not pick up the symlinked workspace, fall back to a sync script instead of the symlink — remove the link and use `rsync -a --delete ~/Documents/GitHub/Foreman/extension/ ~/Documents/GitHub/nimbalyst/packages/extensions/foreman/`, re-running it after each edit. Record which path worked in the repo README before continuing.

- [ ] **Step 9: Launch Nimbalyst and confirm the Foreman button renders**

```bash
cd ~/Documents/GitHub/nimbalyst/packages/electron && npm run dev
```

Expected: Nimbalyst launches. A Foreman button appears in the left navigation gutter. Clicking it fills the main content area with "Foreman is linked" and the workspace path. Confirm no 400px chat sidebar appears on the right — that verifies `aiSupported: false` took effect.

Also confirm the environment is clean:

```bash
echo "${ANTHROPIC_API_KEY:-UNSET}"
```

Expected: `UNSET`.

- [ ] **Step 10: Commit**

```bash
cd ~/Documents/GitHub/Foreman
git add -A
git commit -m "feat: scaffold com.foreman extension with loading fullscreen panel"
```

---

### Task 2: The Foreman theme

The theme is the only brand layer that reaches outside the panel — it recolors the whole host, including the OS title bar (spec A6). It is data-only, so the test is a validation test over the manifest.

**Files:**
- Modify: `extension/manifest.json`
- Create: `extension/src/board/theme.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: the `foreman-day` theme id, namespaced by the host as `com.foreman:foreman-day`.

- [ ] **Step 1: Write the failing test**

`extension/src/board/theme.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- --run extension/src/board/theme.test.ts`
Expected: FAIL — `manifest.contributions.themes` is undefined.

`resolveJsonModule` is needed for the manifest import. If TypeScript complains, add `"resolveJsonModule": true` to the root `tsconfig.json` compilerOptions.

- [ ] **Step 3: Add the theme to the manifest**

Add this `themes` array inside `contributions` in `extension/manifest.json`, as a sibling of `panels`:

```json
    "themes": [
      {
        "id": "foreman-day",
        "name": "Foreman Day",
        "isDark": false,
        "colors": {
          "bg": "#F2EDE3",
          "bg-secondary": "#E8E1D4",
          "bg-tertiary": "#DDD4C4",
          "bg-hover": "rgba(36, 31, 26, 0.05)",
          "bg-selected": "rgba(59, 58, 143, 0.12)",
          "bg-active": "rgba(59, 58, 143, 0.18)",
          "text": "#241F1A",
          "text-muted": "#6B6157",
          "text-faint": "#9A9083",
          "text-disabled": "#B5AC9E",
          "border": "#C9BFAC",
          "border-focus": "#3B3A8F",
          "primary": "#3B3A8F",
          "primary-hover": "#2E2D73",
          "link": "#3B3A8F",
          "link-hover": "#2E2D73",
          "success": "#2F6B4F",
          "warning": "#B07A1E",
          "error": "#A32D22",
          "info": "#46608A"
        }
      }
    ]
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- --run extension/src/board/theme.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Verify the theme applies in the running app**

Rebuild, relaunch, then in Settings choose the Foreman Day theme.

Expected: the whole app turns manila cream, and the OS title bar recolors to `#E8E1D4` with dark symbols. That title-bar change is the proof the theme reaches chrome Foreman does not structurally own.

- [ ] **Step 6: Commit**

```bash
git add extension/manifest.json extension/src/board/theme.test.ts
git commit -m "feat: add Foreman Day theme with job-ticket palette"
```

---

### Task 3: The board domain model

Pure data and pure functions, no React. This is the layer that ports unchanged at escalation, so nothing here may import from the host or from a component.

**Files:**
- Create: `extension/src/board/types.ts`
- Create: `extension/src/board/stages.ts`
- Create: `extension/src/board/transitions.ts`
- Create: `extension/src/board/transitions.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `StageId`, `GateId`, `GateVerdict`, `Chip`, `Ticket`, `STAGES`, `GATES`, `stageIndex(id)`, `gateAfter(stage)`, `canAdvance(ticket)`, `retryExhausted(ticket)`, `verdictOf(ticket, gate)`.

- [ ] **Step 1: Write the types**

`extension/src/board/types.ts`:

```ts
export type StageId = 'intake' | 'ba' | 'dev' | 'qa' | 'review';

export type GateId = 'design' | 'verdict';

/** BMAD gate semantics. A criterion with no runnable assertion is NOT_VERIFIED. */
export type GateVerdict = 'PASS' | 'CONCERNS' | 'FAIL' | 'WAIVED' | 'NOT_VERIFIED';

export type Chip =
  | { kind: 'requirements'; path: string }
  | { kind: 'impl-notes'; path: string }
  | { kind: 'test-report'; path: string; verdict: GateVerdict }
  | { kind: 'gate'; gate: GateId; verdict: GateVerdict | 'AWAITING' }
  | { kind: 'retry'; attempt: number; limit: number };

export interface Ticket {
  id: string;
  title: string;
  stage: StageId;
  chips: Chip[];
  updatedAt: string;
}

export const DEFAULT_RETRY_LIMIT = 3;
```

- [ ] **Step 2: Write the stage and gate tables**

`extension/src/board/stages.ts`:

```ts
import type { StageId, GateId } from './types';

export interface Stage {
  id: StageId;
  label: string;
  /** Shown in the column's empty state. Foreman voice: declarative, no filler. */
  empty: string;
}

export interface Gate {
  id: GateId;
  /** The stage a ticket must leave to reach this gate. */
  after: StageId;
  label: string;
  waiting: string;
}

export const STAGES: readonly Stage[] = [
  { id: 'intake', label: 'Intake', empty: 'No requests waiting.' },
  { id: 'ba', label: 'BA', empty: 'Nothing being specified.' },
  { id: 'dev', label: 'Dev', empty: 'Nothing being built.' },
  { id: 'qa', label: 'QA', empty: 'Nothing under test.' },
  { id: 'review', label: 'Review', empty: 'Nothing awaiting sign-off.' },
];

export const GATES: readonly Gate[] = [
  { id: 'design', after: 'ba', label: 'Design gate', waiting: 'Awaiting your approval' },
  { id: 'verdict', after: 'qa', label: 'Verdict gate', waiting: 'Awaiting QA verdict' },
];

export function stageIndex(id: StageId): number {
  return STAGES.findIndex((s) => s.id === id);
}

export function gateAfter(stage: StageId): Gate | undefined {
  return GATES.find((g) => g.after === stage);
}
```

- [ ] **Step 3: Write the failing transition tests**

`extension/src/board/transitions.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { canAdvance, retryExhausted, verdictOf } from './transitions';
import { gateAfter, stageIndex } from './stages';
import type { Ticket } from './types';

function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'ba',
    chips: [],
    updatedAt: '2026-08-29T00:00:00.000Z',
    ...over,
  };
}

describe('stage ordering', () => {
  it('orders intake before review', () => {
    expect(stageIndex('intake')).toBeLessThan(stageIndex('review'));
  });

  it('puts the design gate after BA and the verdict gate after QA', () => {
    expect(gateAfter('ba')?.id).toBe('design');
    expect(gateAfter('qa')?.id).toBe('verdict');
    expect(gateAfter('dev')).toBeUndefined();
  });
});

describe('canAdvance', () => {
  it('blocks a BA ticket with no design gate chip', () => {
    expect(canAdvance(ticket({ stage: 'ba' }))).toBe(false);
  });

  it('blocks a BA ticket whose design gate is still awaiting', () => {
    const t = ticket({
      stage: 'ba',
      chips: [{ kind: 'gate', gate: 'design', verdict: 'AWAITING' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('allows a BA ticket whose design gate passed', () => {
    const t = ticket({
      stage: 'ba',
      chips: [{ kind: 'gate', gate: 'design', verdict: 'PASS' }],
    });
    expect(canAdvance(t)).toBe(true);
  });

  it('allows a waived gate through', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'WAIVED' }],
    });
    expect(canAdvance(t)).toBe(true);
  });

  it('blocks a failed gate', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'FAIL' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('blocks a not-verified gate, which is never a silent pass', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'NOT_VERIFIED' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('allows a stage with no gate after it', () => {
    expect(canAdvance(ticket({ stage: 'dev' }))).toBe(true);
  });
});

describe('retryExhausted', () => {
  it('is false with no retry chip', () => {
    expect(retryExhausted(ticket())).toBe(false);
  });

  it('is false below the limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 2, limit: 3 }] });
    expect(retryExhausted(t)).toBe(false);
  });

  it('is true at the limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 3, limit: 3 }] });
    expect(retryExhausted(t)).toBe(true);
  });
});

describe('verdictOf', () => {
  it('returns undefined when the gate has no chip', () => {
    expect(verdictOf(ticket(), 'design')).toBeUndefined();
  });

  it('returns the recorded verdict', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'design', verdict: 'CONCERNS' }],
    });
    expect(verdictOf(t, 'design')).toBe('CONCERNS');
  });
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `npm test -- --run extension/src/board/transitions.test.ts`
Expected: FAIL — cannot resolve `./transitions`.

- [ ] **Step 5: Write the transitions**

`extension/src/board/transitions.ts`:

```ts
import { gateAfter } from './stages';
import type { GateId, GateVerdict, Ticket } from './types';

/** Verdicts that let a ticket through a gate. Everything else holds it. */
const PASSING: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'WAIVED']);

export function verdictOf(
  ticket: Ticket,
  gate: GateId
): GateVerdict | 'AWAITING' | undefined {
  for (const chip of ticket.chips) {
    if (chip.kind === 'gate' && chip.gate === gate) return chip.verdict;
  }
  return undefined;
}

export function canAdvance(ticket: Ticket): boolean {
  const gate = gateAfter(ticket.stage);
  if (!gate) return true;
  const verdict = verdictOf(ticket, gate.id);
  if (verdict === undefined || verdict === 'AWAITING') return false;
  return PASSING.has(verdict);
}

export function retryExhausted(ticket: Ticket): boolean {
  for (const chip of ticket.chips) {
    if (chip.kind === 'retry') return chip.attempt >= chip.limit;
  }
  return false;
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm test -- --run extension/src/board/transitions.test.ts`
Expected: PASS, 13 tests.

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/types.ts extension/src/board/stages.ts extension/src/board/transitions.ts extension/src/board/transitions.test.ts
git commit -m "feat: add board domain model with gate-guarded transitions"
```

---

### Task 4: The board shell — columns and gate thresholds

The structural signature: gates render *between* columns, as thresholds a ticket is stamped through.

**Files:**
- Create: `extension/src/styles/tokens.css`
- Create: `extension/src/styles/board.css`
- Create: `extension/src/board/GateThreshold.tsx`
- Create: `extension/src/board/StageColumn.tsx`
- Create: `extension/src/board/BoardPanel.tsx`
- Create: `extension/src/board/BoardPanel.test.tsx`

**Interfaces:**
- Consumes: `STAGES`, `GATES`, `gateAfter` from `stages.ts`; `canAdvance` from `transitions.ts`; `Ticket` from `types.ts`.
- Produces: `<BoardPanel host={...} tickets={...} />`, `<StageColumn stage={...} tickets={...} />`, `<GateThreshold gate={...} count={...} />`.

- [ ] **Step 1: Write the failing test**

`extension/src/board/BoardPanel.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BoardPanel } from './BoardPanel';
import type { Ticket } from './types';
import type { ForemanHost } from '../host';

const host = {
  panelId: 'com.foreman.board',
  extensionId: 'com.foreman',
  theme: 'foreman-day',
  workspacePath: '/tmp/project',
  storage: { get: async () => undefined, set: async () => {} },
  onThemeChanged: () => () => {},
  openFile: () => {},
  close: () => {},
} satisfies ForemanHost;

const tickets: Ticket[] = [
  {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'dev',
    chips: [{ kind: 'impl-notes', path: 'notes.md' }],
    updatedAt: '2026-08-29T00:00:00.000Z',
  },
];

describe('BoardPanel', () => {
  it('renders all five stage columns in pipeline order', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      'Intake', 'BA', 'Dev', 'QA', 'Review',
    ]);
  });

  it('renders both gate thresholds between columns, not inside them', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    expect(screen.getByText('Design gate')).toBeInTheDocument();
    expect(screen.getByText('Verdict gate')).toBeInTheDocument();
  });

  it('places a ticket in its own stage column', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    const dev = screen.getByTestId('column-dev');
    expect(dev).toHaveTextContent('Add session export');
  });

  it('shows the stage empty state when a column has no tickets', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    expect(screen.getByTestId('column-intake')).toHaveTextContent('No requests waiting.');
  });

  it('scopes everything under foreman-root so no host chrome is touched', () => {
    const { container } = render(<BoardPanel host={host} tickets={tickets} />);
    expect(container.firstElementChild).toHaveClass('foreman-root');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- --run extension/src/board/BoardPanel.test.tsx`
Expected: FAIL — cannot resolve `./BoardPanel`.

- [ ] **Step 3: Write the tokens**

The host gives 20 colors and nothing else, so every non-color token is Foreman's. All scoped — never on `:root`.

`extension/src/styles/tokens.css`:

```css
.foreman-root {
  /* Type. Fallbacks carry the board until fonts land in Task 6. */
  --fm-font-display: 'Zilla Slab', Rockwell, 'Roboto Slab', Georgia, serif;
  --fm-font-body: 'Zilla Slab', Georgia, 'Times New Roman', serif;
  --fm-font-data: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;

  --fm-size-stage: 0.6875rem;
  --fm-size-chip: 0.6875rem;
  --fm-size-title: 0.9375rem;
  --fm-size-id: 0.6875rem;

  --fm-track-wide: 0.14em;

  /* Space. A 4px base, named by use rather than by number. */
  --fm-gap-hair: 2px;
  --fm-gap-tight: 6px;
  --fm-gap-card: 12px;
  --fm-gap-column: 16px;

  /* Form. Flat and ruled — no shadows, no gradients, minimal radius. */
  --fm-radius: 2px;
  --fm-rule: 1px solid var(--nim-border);
  --fm-rule-heavy: 2px solid var(--nim-text);
}
```

- [ ] **Step 4: Write the board styles**

`extension/src/styles/board.css`:

```css
@import './tokens.css';

.foreman-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--nim-bg);
  color: var(--nim-text);
  font-family: var(--fm-font-body);
}

.foreman-board {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow-x: auto;
  align-items: stretch;
}

.foreman-column {
  display: flex;
  flex-direction: column;
  flex: 1 0 220px;
  min-width: 220px;
  min-height: 0;
  padding: var(--fm-gap-column);
  gap: var(--fm-gap-card);
}

.foreman-column__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: var(--fm-gap-tight);
  border-bottom: var(--fm-rule-heavy);
}

.foreman-column__name {
  margin: 0;
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-stage);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
}

.foreman-column__count {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-id);
  color: var(--nim-text-faint);
  font-variant-numeric: tabular-nums;
}

.foreman-column__empty {
  font-size: 0.8125rem;
  color: var(--nim-text-faint);
  font-style: italic;
}

/* The gate threshold: a ruled channel between two columns. */
.foreman-gate {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: center;
  gap: var(--fm-gap-tight);
  width: 92px;
  padding: var(--fm-gap-column) var(--fm-gap-tight);
  background: var(--nim-bg-tertiary);
  border-left: var(--fm-rule);
  border-right: var(--fm-rule);
  text-align: center;
}

.foreman-gate__name {
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-stage);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
  color: var(--nim-text-muted);
}

.foreman-gate__waiting {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
  line-height: 1.35;
}

.foreman-gate__count {
  font-family: var(--fm-font-data);
  font-size: 1.25rem;
  font-variant-numeric: tabular-nums;
  color: var(--nim-primary);
}

@media (prefers-reduced-motion: reduce) {
  .foreman-root * {
    animation: none !important;
    transition: none !important;
  }
}
```

- [ ] **Step 5: Write the gate threshold**

`extension/src/board/GateThreshold.tsx`:

```tsx
import type { Gate } from './stages';

export function GateThreshold({ gate, count }: { gate: Gate; count: number }) {
  return (
    <aside className="foreman-gate" data-testid={`gate-${gate.id}`}>
      <span className="foreman-gate__name">{gate.label}</span>
      <span className="foreman-gate__count">{count}</span>
      <span className="foreman-gate__waiting">{gate.waiting}</span>
    </aside>
  );
}
```

- [ ] **Step 6: Write the stage column**

`extension/src/board/StageColumn.tsx`:

```tsx
import type { Stage } from './stages';
import type { Ticket } from './types';

export function StageColumn({ stage, tickets }: { stage: Stage; tickets: Ticket[] }) {
  return (
    <section className="foreman-column" data-testid={`column-${stage.id}`}>
      <div className="foreman-column__head">
        <h3 className="foreman-column__name">{stage.label}</h3>
        <span className="foreman-column__count">{tickets.length}</span>
      </div>
      {tickets.length === 0 ? (
        <p className="foreman-column__empty">{stage.empty}</p>
      ) : (
        tickets.map((t) => (
          <article key={t.id} data-testid={`ticket-${t.id}`}>
            {t.title}
          </article>
        ))
      )}
    </section>
  );
}
```

The plain `<article>` here is replaced by `TicketCard` in Task 5.

- [ ] **Step 7: Write the board panel**

`extension/src/board/BoardPanel.tsx`:

```tsx
import { STAGES, gateAfter } from './stages';
import { canAdvance } from './transitions';
import { StageColumn } from './StageColumn';
import { GateThreshold } from './GateThreshold';
import type { Ticket } from './types';
import type { ForemanHost } from '../host';
import '../styles/board.css';

export function BoardPanel({ host, tickets }: { host: ForemanHost; tickets: Ticket[] }) {
  void host;
  return (
    <div className="foreman-root">
      <div className="foreman-board">
        {STAGES.map((stage) => {
          const inStage = tickets.filter((t) => t.stage === stage.id);
          const gate = gateAfter(stage.id);
          return (
            <div key={stage.id} style={{ display: 'contents' }}>
              <StageColumn stage={stage} tickets={inStage} />
              {gate ? (
                <GateThreshold
                  gate={gate}
                  count={inStage.filter((t) => !canAdvance(t)).length}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npm test -- --run extension/src/board/BoardPanel.test.tsx`
Expected: PASS, 5 tests.

- [ ] **Step 9: Wire the real board into the extension entry**

Replace `extension/src/index.tsx` entirely:

```tsx
import { useState } from 'react';
import { BoardPanel } from './board/BoardPanel';
import type { ForemanPanelProps } from './host';
import type { Ticket } from './board/types';

function ForemanBoard({ host }: ForemanPanelProps) {
  const [tickets] = useState<Ticket[]>([]);
  return <BoardPanel host={host} tickets={tickets} />;
}

export async function activate() {}

export async function deactivate() {}

export const panels = {
  board: { component: ForemanBoard },
};
```

- [ ] **Step 10: Rebuild and confirm in the app**

```bash
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
```

Expected: five ruled columns spanning the content area, with two shaded gate channels between BA/Dev and QA/Review, each column showing its empty state. Confirm the board does not scroll the page horizontally at narrow window widths — the `.foreman-board` container scrolls instead.

- [ ] **Step 11: Commit**

```bash
git add extension/src/styles extension/src/board extension/src/index.tsx
git commit -m "feat: render pipeline board with gates as between-column thresholds"
```

---

### Task 5: The job ticket and the gate stamp

The signature element. Spend the boldness here and keep everything else quiet.

**Files:**
- Create: `extension/src/board/Chip.tsx`
- Create: `extension/src/board/GateStamp.tsx`
- Create: `extension/src/board/TicketCard.tsx`
- Create: `extension/src/board/TicketCard.test.tsx`
- Modify: `extension/src/board/StageColumn.tsx`
- Modify: `extension/src/styles/board.css`

**Interfaces:**
- Consumes: `Chip`, `Ticket`, `GateVerdict` from `types.ts`; `retryExhausted` from `transitions.ts`.
- Produces: `<TicketCard ticket={...} onOpen={...} />`, `<GateStamp verdict={...} />`, `<ChipTag chip={...} />`.

- [ ] **Step 1: Write the failing test**

`extension/src/board/TicketCard.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketCard } from './TicketCard';
import type { Ticket } from './types';

function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'qa',
    chips: [],
    updatedAt: '2026-08-29T00:00:00.000Z',
    ...over,
  };
}

describe('TicketCard', () => {
  it('shows the ticket id and title', () => {
    render(<TicketCard ticket={ticket()} onOpen={() => {}} />);
    expect(screen.getByText('FM-001')).toBeInTheDocument();
    expect(screen.getByText('Add session export')).toBeInTheDocument();
  });

  it('labels a requirements chip', () => {
    const t = ticket({ chips: [{ kind: 'requirements', path: 'req.md' }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByText('REQ')).toBeInTheDocument();
  });

  it('shows a retry chip as attempt over limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 2, limit: 3 }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByText('RETRY 2/3')).toBeInTheDocument();
  });

  it('marks an exhausted ticket so a halt is visible on the board', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 3, limit: 3 }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-exhausted', 'true');
  });

  it('stamps the gate verdict when one is recorded', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'PASS' }],
    });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    const stamp = screen.getByTestId('stamp-PASS');
    expect(stamp).toHaveTextContent('PASS');
  });

  it('renders NOT_VERIFIED as readable words, never as a silent pass', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'NOT_VERIFIED' }],
    });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByTestId('stamp-NOT_VERIFIED')).toHaveTextContent('NOT VERIFIED');
  });

  it('opens the ticket on click', async () => {
    const onOpen = vi.fn();
    render(<TicketCard ticket={ticket()} onOpen={onOpen} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });

  it('opens the ticket from the keyboard', async () => {
    const onOpen = vi.fn();
    render(<TicketCard ticket={ticket()} onOpen={onOpen} />);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });
});
```

Add `@testing-library/user-event` to the root devDependencies:

```bash
npm i -D @testing-library/user-event@^14.6.1
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- --run extension/src/board/TicketCard.test.tsx`
Expected: FAIL — cannot resolve `./TicketCard`.

- [ ] **Step 3: Write the chip**

`extension/src/board/Chip.tsx`:

```tsx
import type { Chip } from './types';

/** Short, typed labels. A chip labels; it does not also explain. */
function labelFor(chip: Chip): string {
  switch (chip.kind) {
    case 'requirements':
      return 'REQ';
    case 'impl-notes':
      return 'NOTES';
    case 'test-report':
      return 'TESTS';
    case 'gate':
      return chip.gate === 'design' ? 'GATE 1' : 'GATE 2';
    case 'retry':
      return `RETRY ${chip.attempt}/${chip.limit}`;
  }
}

export function ChipTag({ chip }: { chip: Chip }) {
  return <span className="foreman-chip" data-kind={chip.kind}>{labelFor(chip)}</span>;
}
```

- [ ] **Step 4: Write the gate stamp**

`extension/src/board/GateStamp.tsx`:

```tsx
import type { GateVerdict } from './types';

const WORDS: Record<GateVerdict, string> = {
  PASS: 'PASS',
  CONCERNS: 'CONCERNS',
  FAIL: 'FAIL',
  WAIVED: 'WAIVED',
  NOT_VERIFIED: 'NOT VERIFIED',
};

export function GateStamp({ verdict }: { verdict: GateVerdict }) {
  return (
    <span
      className="foreman-stamp"
      data-verdict={verdict}
      data-testid={`stamp-${verdict}`}
    >
      {WORDS[verdict]}
    </span>
  );
}
```

- [ ] **Step 5: Write the ticket card**

`extension/src/board/TicketCard.tsx`:

```tsx
import { ChipTag } from './Chip';
import { GateStamp } from './GateStamp';
import { retryExhausted } from './transitions';
import type { Ticket } from './types';

export function TicketCard({
  ticket,
  onOpen,
}: {
  ticket: Ticket;
  onOpen: (id: string) => void;
}) {
  const exhausted = retryExhausted(ticket);
  const gateChip = ticket.chips.find((c) => c.kind === 'gate');
  const stamped =
    gateChip && gateChip.kind === 'gate' && gateChip.verdict !== 'AWAITING'
      ? gateChip.verdict
      : undefined;

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
      tabIndex={0}
      role="button"
      onClick={() => onOpen(ticket.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(ticket.id);
        }
      }}
    >
      <header className="foreman-ticket__head">
        <span className="foreman-ticket__id">{ticket.id}</span>
        {stamped ? <GateStamp verdict={stamped} /> : null}
      </header>
      <h4 className="foreman-ticket__title">{ticket.title}</h4>
      {ticket.chips.length > 0 ? (
        <footer className="foreman-ticket__chips">
          {ticket.chips
            .filter((c) => c.kind !== 'gate')
            .map((c, i) => (
              <ChipTag key={`${c.kind}-${i}`} chip={c} />
            ))}
        </footer>
      ) : null}
    </article>
  );
}
```

- [ ] **Step 6: Style the ticket and the stamp**

Append to `extension/src/styles/board.css`:

```css
.foreman-ticket {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-tight);
  padding: var(--fm-gap-card);
  background: var(--nim-bg-secondary);
  border: var(--fm-rule);
  border-left: 3px solid var(--nim-text);
  border-radius: var(--fm-radius);
  cursor: pointer;
  text-align: left;
}

.foreman-ticket:hover {
  background: var(--nim-bg-hover);
}

.foreman-ticket:focus-visible {
  outline: 2px solid var(--nim-border-focus);
  outline-offset: 2px;
}

.foreman-ticket[data-exhausted='true'] {
  border-left-color: var(--nim-error);
}

.foreman-ticket__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--fm-gap-tight);
}

.foreman-ticket__id {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-id);
  letter-spacing: 0.06em;
  color: var(--nim-text-faint);
}

.foreman-ticket__title {
  margin: 0;
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-title);
  font-weight: 500;
  line-height: 1.3;
}

.foreman-ticket__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fm-gap-hair);
}

.foreman-chip {
  padding: 1px 5px;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  letter-spacing: 0.06em;
  color: var(--nim-text-muted);
  border: var(--fm-rule);
  border-radius: var(--fm-radius);
}

.foreman-chip[data-kind='retry'] {
  color: var(--nim-warning);
  border-color: var(--nim-warning);
}

/* The signature: an inked, slightly askew inspection stamp. */
.foreman-stamp {
  padding: 2px 6px;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  color: var(--nim-success);
  border: 2px solid currentColor;
  border-radius: var(--fm-radius);
  transform: rotate(-3deg);
  opacity: 0.9;
}

.foreman-stamp[data-verdict='CONCERNS'] { color: var(--nim-warning); }
.foreman-stamp[data-verdict='FAIL'] { color: var(--nim-error); }
.foreman-stamp[data-verdict='NOT_VERIFIED'] { color: var(--nim-error); }
.foreman-stamp[data-verdict='WAIVED'] { color: var(--nim-text-faint); }
```

- [ ] **Step 7: Use the card in the column**

In `extension/src/board/StageColumn.tsx`, add the import and replace the `<article>` block:

```tsx
import { TicketCard } from './TicketCard';
```

Replace the tickets branch of the ternary with:

```tsx
        tickets.map((t) => (
          <TicketCard key={t.id} ticket={t} onOpen={() => {}} />
        ))
```

- [ ] **Step 8: Run the full suite to verify it passes**

Run: `npm test -- --run`
Expected: PASS — all tests across theme, transitions, board, and ticket card.

- [ ] **Step 9: Commit**

```bash
git add extension/src/board extension/src/styles/board.css package.json
git commit -m "feat: add job ticket card with stamped gate verdicts"
```

---

### Task 6: Identity polish — fonts, persistence, and the masthead

Closes the gap between "a themed panel" and "a Foreman app."

**Files:**
- Modify: `extension/package.json`, `extension/src/styles/tokens.css`
- Modify: `extension/src/board/BoardPanel.tsx`, `extension/src/index.tsx`
- Modify: `NOTICE`
- Create: `extension/src/board/Masthead.tsx`
- Create: `extension/src/board/useTickets.ts`
- Create: `extension/src/board/useTickets.test.ts`

**Interfaces:**
- Consumes: `ForemanHost.storage` from `host.d.ts`; `Ticket` from `types.ts`.
- Produces: `useTickets(host)` returning `{ tickets, setTickets }`; `<Masthead workspaceName={...} counts={...} />`.

- [ ] **Step 1: Bundle the typefaces**

Both are OFL. Vite inlines them as data URIs given the `assetsInlineLimit` set in Task 1, so the extension ships one CSS file with no external asset paths.

```bash
cd ~/Documents/GitHub/Foreman/extension
npm i @fontsource/zilla-slab@^5 @fontsource/ibm-plex-mono@^5
```

Add to the top of `extension/src/styles/tokens.css`, above the `.foreman-root` block:

```css
@import '@fontsource/zilla-slab/400.css';
@import '@fontsource/zilla-slab/500.css';
@import '@fontsource/zilla-slab/600.css';
@import '@fontsource/ibm-plex-mono/400.css';
@import '@fontsource/ibm-plex-mono/600.css';
```

The fallback stacks already in `tokens.css` stay unchanged — they cover the moment before the faces load.

- [ ] **Step 2: Record the font licenses**

Append to `NOTICE`:

```
--------------------------------------------------------------------------
Zilla Slab — Copyright (c) 2017 Mozilla Foundation
IBM Plex Mono — Copyright (c) 2017 IBM Corp.
--------------------------------------------------------------------------
Both licensed under the SIL Open Font License, Version 1.1.
Full text: https://scripts.sil.org/OFL
```

- [ ] **Step 3: Write the failing persistence test**

`extension/src/board/useTickets.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTickets } from './useTickets';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

function hostWith(stored?: Ticket[]) {
  const set = vi.fn(async () => {});
  const host = {
    panelId: 'com.foreman.board',
    extensionId: 'com.foreman',
    theme: 'foreman-day',
    workspacePath: '/tmp/project',
    storage: { get: async () => stored, set },
    onThemeChanged: () => () => {},
    openFile: () => {},
    close: () => {},
  } as unknown as ForemanHost;
  return { host, set };
}

const sample: Ticket = {
  id: 'FM-001',
  title: 'Add session export',
  stage: 'ba',
  chips: [],
  updatedAt: '2026-08-29T00:00:00.000Z',
};

describe('useTickets', () => {
  it('starts empty when storage holds nothing', async () => {
    const { host } = hostWith(undefined);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toEqual([]));
  });

  it('restores tickets written by an earlier session', async () => {
    const { host } = hostWith([sample]);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toHaveLength(1));
    expect(result.current.tickets[0].id).toBe('FM-001');
  });

  it('writes tickets back to storage under a versioned key', async () => {
    const { host, set } = hostWith([]);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toEqual([]));
    await act(async () => {
      result.current.setTickets([sample]);
    });
    await waitFor(() => expect(set).toHaveBeenCalledWith('board.v1', [sample]));
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npm test -- --run extension/src/board/useTickets.test.ts`
Expected: FAIL — cannot resolve `./useTickets`.

- [ ] **Step 5: Write the persistence hook**

`extension/src/board/useTickets.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

const KEY = 'board.v1';

export function useTickets(host: ForemanHost) {
  const [tickets, setTicketsState] = useState<Ticket[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void host.storage.get<Ticket[]>(KEY).then((stored) => {
      if (cancelled) return;
      setTicketsState(stored ?? []);
      loaded.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [host]);

  const setTickets = useCallback(
    (next: Ticket[]) => {
      setTicketsState(next);
      // Guarded so the initial load cannot immediately write an empty board
      // back over stored tickets.
      if (loaded.current) void host.storage.set(KEY, next);
    },
    [host]
  );

  return { tickets, setTickets };
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm test -- --run extension/src/board/useTickets.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 7: Write the masthead**

The panel cannot own the host title bar, so Foreman states its own name at the top of its canvas. This is the chrome-vs-canvas split made deliberate rather than accidental.

`extension/src/board/Masthead.tsx`:

```tsx
export function Masthead({
  workspaceName,
  open,
  blocked,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
    </header>
  );
}
```

Append to `extension/src/styles/board.css`:

```css
.foreman-masthead {
  display: flex;
  align-items: baseline;
  gap: var(--fm-gap-card);
  padding: var(--fm-gap-tight) var(--fm-gap-column);
  background: var(--nim-bg-secondary);
  border-bottom: var(--fm-rule-heavy);
}

.foreman-masthead__mark {
  font-family: var(--fm-font-display);
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
}

.foreman-masthead__project {
  font-family: var(--fm-font-body);
  font-size: 0.8125rem;
  color: var(--nim-text-muted);
}

.foreman-masthead__tally {
  margin-left: auto;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
  font-variant-numeric: tabular-nums;
}
```

- [ ] **Step 8: Mount the masthead and persistence**

In `extension/src/board/BoardPanel.tsx`, add the imports:

```tsx
import { Masthead } from './Masthead';
```

`canAdvance` is already imported from Task 4.

and render the masthead as the first child of `.foreman-root`, above `.foreman-board`:

```tsx
      <Masthead
        workspaceName={host.workspacePath.split('/').filter(Boolean).pop() ?? 'Project'}
        open={tickets.length}
        blocked={tickets.filter((t) => !canAdvance(t)).length}
      />
```

Remove the now-unneeded `void host;` line if it is still present.

Then replace `extension/src/index.tsx`:

```tsx
import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import type { ForemanPanelProps } from './host';

function ForemanBoard({ host }: ForemanPanelProps) {
  const { tickets } = useTickets(host);
  return <BoardPanel host={host} tickets={tickets} />;
}

export async function activate() {}

export async function deactivate() {}

export const panels = {
  board: { component: ForemanBoard },
};
```

- [ ] **Step 9: Run the full suite and typecheck**

```bash
npm test -- --run
npm run typecheck
```

Expected: all tests pass, no type errors.

- [ ] **Step 10: Rebuild and review against the design system**

```bash
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
```

Check each of these in the running app, and fix anything that fails:

- Zilla Slab renders in stage names, ticket titles, and the masthead mark.
- IBM Plex Mono renders in chips, ticket ids, counts, and stamps.
- The gate stamp is legibly askew and is the most arresting thing on screen.
- Nothing outside `.foreman-root` has changed appearance beyond the theme colors.
- Tab reaches every ticket with a visible focus ring.
- At 900px window width the board scrolls inside itself; the page does not.
- With reduced motion enabled, nothing animates.

- [ ] **Step 11: Commit**

```bash
cd ~/Documents/GitHub/Foreman
git add -A
git commit -m "feat: bundle Foreman typefaces, persist the board, add the masthead"
```

---

## What this plan deliberately leaves out

These are the next plans, in dependency order. Each produces working software on its own.

- **Plan 2 — Memory and typed handoffs.** A backend module registering an MCP server over the reused `nimbalyst-memory` engine, plus Foreman's typed handoff artifacts: requirements with Given/When/Then, implementation notes, and the structured test report. One session writes, another reads. This is the spine, and the pipeline cannot be built without it.
- **Plan 3 — The three roles.** BA, Engineer, and QA as Claude Code subagents plus hooks plus skills, borrowing BMAD personas. Prototype natively first and measure how much orchestration is actually left to write.
- **Plan 4 — Gates and stage advancement.** The design gate as a real board step: review, edit, approve, supply the design. Wiring `canAdvance` to actual session spawning on worktree branches.
- **Plan 5 — The QA loop.** Test generation mapped 1:1 to criteria, real execution, the BMAD verdict, and bounded loop-back. Rev 2 is explicit that this is where months go — descope to run-and-report if it fights back, and add the autonomous loop later.

---

## Self-Review

**Spec coverage.** Plan 1 covers spec §2 (extension base, closed-source with `NOTICE`), A5 (`aiSupported: false`, everything scoped under `.foreman-root`), A6 (20-key theme, panel-scoped typography), A7 (licensing notices for Nimbalyst and both OFL fonts), A8 (link into `packages/extensions/` for built-in trust), A9 (verified entry, panel, and host contracts), and the board columns and typed chips from §4. Deliberately deferred and assigned above: the memory layer, the roles, session spawning, and the QA loop. Global constraint on `ANTHROPIC_API_KEY` is asserted in Task 1 Step 9.

**Placeholder scan.** No TBDs. Every code step carries complete content. Task 4 Step 6's plain `<article>` is explicitly labelled as replaced in Task 5 Step 7 rather than left as an implied gap. Task 1 Step 8 names a concrete fallback (rsync) rather than saying "if it doesn't work, fix it."

**Type consistency.** `Ticket`, `Chip`, `StageId`, `GateId`, and `GateVerdict` are defined once in `types.ts` and used unchanged in `stages.ts`, `transitions.ts`, `Chip.tsx`, `GateStamp.tsx`, `TicketCard.tsx`, `BoardPanel.tsx`, and `useTickets.ts`. `ForemanHost` is defined once in `host.d.ts` and consumed identically in tests and components. `canAdvance`, `retryExhausted`, and `verdictOf` keep their Task 3 signatures where Tasks 5 and 6 use them. `GateVerdict` includes `NOT_VERIFIED` from first definition, so the "never a silent pass" rule holds in the type system rather than by convention.

One gap worth naming: `GateStamp` takes `GateVerdict` while a gate chip's verdict is `GateVerdict | 'AWAITING'`. `TicketCard` narrows this explicitly before rendering, so `'AWAITING'` can never reach the stamp. That narrowing is load-bearing — do not remove it.
