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
    on(event: TimelineEvent, listener: () => void): void;
    on(event: 'finished_edit', listener: (data: { aspects?: EditAspects }) => void): void;
    on(event: 'undo' | 'redo', listener: (data: { entry?: { before?: { aspects?: EditAspects } } }) => void): void;
    removeListener(event: string, listener: (...data: any[]) => void): void;
  };

  type TimelineEvent = 'timeline_play' | 'timeline_pause' | 'display_animation_frame' | 'select_animation';

  /** What an edit touched. */
  interface EditAspects {
    keyframes?: unknown;
    animations?: unknown;
  }

  const Timeline: { time: number; playing: boolean; playback_speed: number };

  const BarItems: { looped_animation_playback?: { value: boolean } };

  class Panel {
    constructor(
      id: string,
      options: {
        name: string;
        icon: string;
        condition: { modes: 'animate'[] };
        default_position: { slot: 'left_bar' | 'right_bar'; height: number };
        component: { data: () => object; methods: Record<string, (...args: any[]) => void>; template: string };
      },
    );
    delete(): void;
  }

  interface BlockbenchAnimation {
    name: string;
    loop: 'once' | 'hold' | 'loop';
    length: number;
    select(): void;
  }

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
    selected: BlockbenchAnimation | null;
    all: BlockbenchAnimation[];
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
