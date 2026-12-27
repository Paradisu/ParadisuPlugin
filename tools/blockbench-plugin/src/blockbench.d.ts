/**
 * The parts of Blockbench's plugin API this plugin uses, checked against Blockbench 5.2.4. Kept by hand, so that a
 * misused name fails the type check.
 */
declare global {
  function requireNativeModule(name: 'net'): typeof import('node:net') | undefined;
  function requireNativeModule(name: 'crypto'): typeof import('node:crypto');
  function requireNativeModule(name: 'fs', options: { scope: string }): typeof import('node:fs') | undefined;

  interface FormField {
    label: string;
    type?: 'text' | 'number' | 'select' | 'textarea' | 'password';
    value?: string | number;
    options?: Record<string, string>;
    description?: string;
  }

  class Action {
    constructor(id: string, options: { name: string; icon: string; description?: string; click: () => void });
    delete(): void;
  }

  class Dialog {
    constructor(options: {
      id: string;
      title: string;
      form: Record<string, FormField>;
      onConfirm: (result: Record<string, string | number>) => void;
    });
    show(): void;
  }

  const MenuBar: { addAction(action: Action, path: string): void };

  const Blockbench: {
    showQuickMessage(message: string, milliseconds?: number): void;
    showMessageBox(options: { title: string; message: string }): void;
    pickDirectory(options: { title?: string; resource_id?: string }): string | null | undefined;
    on(event: 'saved_state_changed', listener: (data: { saved: boolean }) => void): void;
    removeListener(event: 'saved_state_changed', listener: (data: { saved: boolean }) => void): void;
  };

  interface CompileEvent {
    model: { paradisu?: unknown };
  }
  const Codecs: {
    project: {
      compile(): string;
      on(event: 'compile' | 'parsed', listener: (data: CompileEvent) => void): void;
      removeListener(event: 'compile' | 'parsed', listener: (data: CompileEvent) => void): void;
    };
  };

  /** The open model, or undefined on the start screen. */
  const Project:
    | { uuid: string; name: string; save_path: string; export_path: string; saved: boolean; paradisu?: unknown }
    | undefined;

  /** Blockbench's `Animation`, whose name the DOM also has. */
  interface BlockbenchAnimations {
    selected: { name: string; select(): void } | null;
    all: { name: string; select(): void }[];
  }

  const Group: { all: { name: string; select(): void }[] };

  const BBPlugin: {
    register(
      id: string,
      options: {
        title: string;
        author: string;
        description: string;
        icon: string;
        version: string;
        variant: 'desktop';
        min_version: string;
        onload: () => void;
        onunload: () => void;
      },
    ): void;
  };
}

export {};
