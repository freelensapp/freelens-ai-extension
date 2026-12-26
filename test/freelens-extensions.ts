// Minimal stub of `@freelensapp/extensions` for unit tests.
//
// The published package is a shim that reads `Common`, `Main` and `Renderer`
// off `globalThis.FreelensExtensionApi`, which the Freelens host sets before it
// loads an extension. A Vitest process has no host, so importing the real
// package throws. `vitest.config.ts` aliases the import to this file instead.
// The package ships no mocks of its own to use in its place.
//
// Only the surface the tests exercise is stubbed here, and only at runtime: the
// tests are type-checked against the real declaration of the package. Extend it
// as your tests need more of the host API.
import React from "react";
import { vi } from "vitest";

// Minimal stand-in for the host `ExtensionStore` base class. The real one
// persists to disk: it loads the saved model with `fromStore()` and saves it
// whenever `toJSON()` changes. The stub keeps subclass state in memory so store
// logic (e.g. `PreferencesStore`) can be used in tests. As in the host, a store
// is a singleton per class; `resetInstance()` drops it between tests.
const instances = new Map<unknown, unknown>();

class ExtensionStore<_T> {
  constructor(_params: unknown) {}
  loadExtension(_extension: unknown): void {}
  static createInstance<T>(this: new () => T): T {
    const instance = new this();
    instances.set(this, instance);
    return instance;
  }
  static getInstance<T>(this: new () => T): T {
    return instances.get(this) as T;
  }
  static getInstanceOrCreate<T>(this: new () => T): T {
    return (
      (instances.get(this) as T | undefined) ?? (ExtensionStore.createInstance as (this: new () => T) => T).call(this)
    );
  }
  static resetInstance(this: unknown): void {
    instances.delete(this);
  }
}

// Stand-in for the host's `Common.Credentials`: the values per extension
// instance, in memory. `credentialsOf(extension)` gives a test the same object
// as the extension gets, and `secretStore.available = false` a system without a
// secret store, where every method but `isAvailable()` rejects as the host's.
export const secretStore = { available: true };
const credentials = new WeakMap<object, ReturnType<typeof createCredentials>>();

function createCredentials() {
  const values = new Map<string, string>();
  const requireStore = () => {
    if (!secretStore.available) throw new Error("Encrypted credential storage is not available");
  };
  return {
    isAvailable: vi.fn(async () => secretStore.available),
    get: vi.fn(async (key: string) => {
      requireStore();
      return values.get(key);
    }),
    set: vi.fn(async (key: string, value: string) => {
      requireStore();
      values.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      requireStore();
      values.delete(key);
    }),
    keys: vi.fn(async () => {
      requireStore();
      return [...values.keys()];
    }),
  };
}

export function credentialsOf(extension: object) {
  const existing = credentials.get(extension);
  if (existing) return existing;
  const created = createCredentials();
  credentials.set(extension, created);
  return created;
}

// Stand-ins for `Main.Ipc` and `Renderer.Ipc`, singletons per class as the
// host's.
class Ipc {
  constructor(readonly extension: unknown) {}
  static createInstance<T>(this: new (extension: unknown) => T, extension: unknown): T {
    const existing = instances.get(this) as T | undefined;
    if (existing) return existing;
    const instance = new this(extension);
    instances.set(this, instance);
    return instance;
  }
  static getInstance<T>(this: new (extension: unknown) => T): T {
    const instance = instances.get(this) as T | undefined;
    if (!instance) throw new TypeError(`instance of ${this.name} is not created`);
    return instance;
  }
  static resetInstance(this: unknown): void {
    instances.delete(this);
  }
}

class MainIpc extends Ipc {
  handle = vi.fn();
}

class RendererIpc extends Ipc {
  invoke = vi.fn<(channel: string, ...args: unknown[]) => Promise<unknown>>(async () => undefined);
}

export const Common = {
  App: {
    appName: "Freelens",
    version: "2.2.0",
    isMac: false,
    isLinux: false,
    isWindows: false,
    isFlatpak: false,
    isSnap: false,
    issuesTrackerUrl: "https://github.com/freelensapp/freelens/issues",
    getEnabledExtensions: vi.fn<() => string[]>(() => []),
  },
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  Clusters: {
    ClusterConnectionStatus: {
      CONNECTING: "connecting",
      CONNECTED: "connected",
      DISCONNECTED: "disconnected",
      DISCONNECTING: "disconnecting",
    },
  },
  Credentials: {
    forExtension: credentialsOf,
  },
  Store: {
    ExtensionStore,
  },
};

// Minimal stand-in for the host's main extension base class: the lifecycle
// methods are called by the tests themselves.
class LensExtension {}

export const Main = {
  LensExtension,
  Ipc: MainIpc,
  Catalog: {
    getAllClusters: vi.fn<() => unknown[]>(() => []),
    getClusterById: vi.fn<(id: string) => unknown>(() => undefined),
  },
  K8sApi: {
    KubeJsonApi: {
      forCluster: vi.fn<(clusterId: string) => unknown>(),
    },
  },
  Shell: {
    getEnvironment: vi.fn<(clusterId?: string, options?: unknown) => Promise<Record<string, string>>>(),
    getHelmPath: vi.fn<(clusterId: string) => Promise<string>>(),
    getKubectlPath: vi.fn<(clusterId: string, options?: unknown) => Promise<string>>(),
  },
  Util: {
    fetch: vi.fn<(url: string | URL, init?: unknown) => Promise<unknown>>(),
  },
};

// Plain DOM stand-ins for the host components the views render, with the props
// the views pass. The editor shows its value as text, so a test can find it, and
// one that can be edited is a text area.
interface ButtonProps {
  label?: string;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
}

function Button({ label, className, disabled, onClick }: ButtonProps) {
  return React.createElement("button", { type: "button", className, disabled, onClick }, label);
}

// Without the closing with Escape and a click outside, which are the host's.
function Dialog({ isOpen, children }: { isOpen?: boolean; children?: React.ReactNode }) {
  return isOpen ? React.createElement(React.Fragment, null, children) : null;
}

function MenuItem({ onClick, children }: { onClick?: () => void; children?: React.ReactNode }) {
  return React.createElement("div", { role: "menuitem", onClick }, children);
}

interface MonacoEditorProps {
  value: string;
  onChange?: (value: string) => void;
  options?: { ariaLabel?: string };
}

function MonacoEditor({ value, onChange, options }: MonacoEditorProps) {
  if (onChange) {
    return React.createElement("textarea", {
      "aria-label": options?.ariaLabel,
      value,
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value),
    });
  }
  return React.createElement("pre", { "data-testid": "monaco-editor" }, value);
}

function Icon({ tooltip, onClick }: { tooltip?: string; onClick?: () => void }) {
  // Only an interactive icon is a button, which another button cannot contain.
  return onClick
    ? React.createElement("button", { type: "button", "aria-label": tooltip, onClick })
    : React.createElement("i", { "aria-label": tooltip });
}

interface InputProps {
  type?: string;
  placeholder?: string;
  value?: string;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

// The host's Input calls `onChange` and `onSubmit` with the value.
function Input({ type, placeholder, value, onChange, onSubmit, onFocus, onBlur }: InputProps) {
  return React.createElement("input", {
    type,
    placeholder,
    value,
    onFocus,
    onBlur,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange?.(event.target.value),
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") onSubmit?.(event.currentTarget.value);
    },
  });
}

interface SelectProps {
  options: { value: unknown; label: string }[];
  onChange?: (option: { value: unknown; label: string } | null) => void;
  onMenuOpen?: () => void;
  onInputChange?: (value: string) => void;
  "aria-label"?: string;
  placeholder?: string;
  noOptionsMessage?: () => React.ReactNode;
}

// One button per option, and one that clears the selection as react-select
// does, with `null`. A Select that reads what is typed has its field too, whose
// focus opens the menu.
function Select({
  options,
  onChange,
  onMenuOpen,
  onInputChange,
  "aria-label": label,
  placeholder,
  noOptionsMessage,
}: SelectProps) {
  return React.createElement(
    "div",
    { "data-testid": "select" },
    onInputChange &&
      React.createElement("input", {
        key: "input",
        role: "combobox",
        "aria-label": label,
        placeholder,
        onFocus: onMenuOpen,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => onInputChange(event.target.value),
      }),
    options.length === 0 && noOptionsMessage && React.createElement("div", { key: "empty" }, noOptionsMessage()),
    ...options.map((option) =>
      React.createElement(
        "button",
        { type: "button", key: option.label, onClick: () => onChange?.(option) },
        option.label,
      ),
    ),
    React.createElement("button", { type: "button", key: "clear", onClick: () => onChange?.(null) }, "Clear"),
  );
}

// The host's Switch passes its other props to the checkbox and calls
// `onChange` with the checked state.
function Switch({ onChange, ...props }: { checked?: boolean; onChange?: (checked: boolean) => void }) {
  return React.createElement("input", {
    ...props,
    type: "checkbox",
    role: "switch",
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange?.(event.target.checked),
  });
}

function NamespaceSelectFilter({ id }: { id: string }) {
  return React.createElement("div", { "data-testid": id });
}

function HorizontalLine() {
  return React.createElement("hr");
}

export const Renderer = {
  Ipc: RendererIpc,
  Catalog: {
    getActiveCluster: vi.fn<() => { id: string } | undefined>(() => undefined),
  },
  K8sApi: {
    // The namespace filter of the frame, with nothing selected.
    namespaceStore: {
      get allowedNamespaces() {
        return ["default", "kube-system"];
      },
      get contextNamespaces() {
        return ["default", "kube-system"];
      },
      get areAllSelectedImplicitly() {
        return true;
      },
    },
  },
  Component: {
    Button,
    Dialog,
    HorizontalLine,
    Icon,
    Input,
    MenuItem,
    MonacoEditor,
    NamespaceSelectFilter,
    Select,
    Switch,
    createTerminalTab: vi.fn(),
    terminalStore: {
      getTerminal: vi.fn(),
      sendCommand: vi.fn(),
    },
  },
};
