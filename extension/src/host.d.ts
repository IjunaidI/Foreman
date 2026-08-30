/**
 * The slice of the Nimbalyst extension host contract Foreman consumes.
 * Mirrors PanelHost from @nimbalyst/extension-sdk. Declared locally so this
 * repo builds and tests without the unpublished SDK present, and so the
 * dependency is an interface Foreman owns rather than a package it imports.
 */
export interface ForemanStorage {
  /** Synchronous by design in the host SDK — only writes are async. */
  get<T>(key: string): T | undefined;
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

/**
 * The slice of ExtensionServices Foreman uses. `callBackendTool` is NOT on
 * PanelHost — it lives here, and the panel only reaches it because index.tsx
 * captures this object during activate(). Tool names are namespaced by the host
 * as `foreman.<tool>`.
 */
export interface ForemanServices {
  ai?: {
    callBackendTool(
      toolName: string,
      args?: Record<string, unknown>,
      workspacePath?: string
    ): Promise<unknown>;
  };
}

export interface ExtensionContextLike {
  services: ForemanServices;
}
