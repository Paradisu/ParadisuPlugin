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
    type?: 'text' | 'number' | 'select' | 'textarea' | 'password' | 'checkbox' | 'color' | 'info';
    value?: string | number | boolean;
    options?: Record<string, string>;
    description?: string;
    text?: string;
    min?: number;
    max?: number;
    step?: number;
  }

  class Action {
    constructor(
      id: string,
      options: {
        name: string;
        icon: string;
        description?: string;
        category?: string;
        condition?: unknown;
        click: () => void;
      },
    );
    id?: string;
    click(): void;
    delete(): void;
  }

  class MenuSeparator {
    constructor(id?: string, label?: string);
  }

  class Menu {
    constructor(structure: unknown[], options?: { searchable?: boolean });
    structure: unknown[];
    addAction(action: unknown, path?: string): void;
    removeAction(action: unknown): void;
  }

  class BarMenu {
    constructor(id: string, structure: (Action | string | { name: string; icon?: string; click?: () => void; children?: any[] })[], options?: { name?: string });
    delete(): void;
  }

  class Dialog {
    constructor(options: {
      id: string;
      title: string;
      width?: number;
      form?: Record<string, FormField>;
      lines?: string[];
      component?: {
        data: () => object;
        computed?: Record<string, (...args: any[]) => any>;
        methods?: Record<string, (...args: any[]) => any>;
        template: string;
        mounted?: (this: any) => void;
        destroyed?: () => void;
      };
      buttons?: string[];
      onConfirm?: (result: Record<string, any>) => void;
      onCancel?: () => void;
    });
    show(): void;
    hide(): void;
  }

  const MenuBar: {
    addAction(action: Action | BarMenu, path: string): void;
    menus: Record<string, BarMenu>;
    update(): void;
  };

  const Blockbench: {
    showQuickMessage(message: string, milliseconds?: number): void;
    showMessageBox(options: { title: string; message: string }): void;
    pickDirectory(options: { title?: string; resource_id?: string }): string | null | undefined;
    import(options: { extensions: string[]; type: string }, callback: (files: { name: string; content: string }[]) => void): void;
    on(event: 'saved_state_changed', listener: (data: { saved: boolean }) => void): void;
    on(event: TimelineEvent, listener: () => void): void;
    on(event: 'select_project' | 'close_project' | 'update_selection', listener: (...args: any[]) => void): void;
    on(event: 'finished_edit', listener: (data: { aspects?: EditAspects }) => void): void;
    on(event: 'undo' | 'redo', listener: (data: { entry?: { before?: { aspects?: EditAspects } } }) => void): void;
    removeListener(event: string, listener: (...data: any[]) => void): void;
  };

  type TimelineEvent =
    | 'timeline_play'
    | 'timeline_pause'
    | 'display_animation_frame'
    | 'select_animation'
    | 'select_mode';

  /** What an edit touched. */
  interface EditAspects {
    keyframes?: unknown;
    animations?: unknown;
    outliner?: unknown;
    group?: unknown;
  }

  const Timeline: {
    time: number;
    playing: boolean;
    playback_speed: number;
    selected_animator?: GeneralAnimator | null;
    setTime(seconds: number): void;
  };

  const BarItems: {
    looped_animation_playback?: { value: boolean };
    add_element?: { side_menu?: Menu };
  };

  class Panel {
    constructor(
      id: string,
      options: {
        name: string;
        icon: string;
        condition: { modes: ('edit' | 'animate' | 'paint' | 'display')[] };
        default_position: { slot: 'left_bar' | 'right_bar'; height: number };
        component: { data: () => object; methods: Record<string, (...args: any[]) => void>; template: string };
      },
    );
    delete(): void;
  }

  interface EffectAnimatorData {
    [channel: string]: import('./overlay.ts').EffectKeyframeData[] | undefined;
    addKeyframe?: (data: { channel: string; time: number; data_points: Record<string, any>[] }) => unknown;
  }

  interface BoneKeyframeData {
    channel: 'position' | 'rotation' | 'scale';
    time: number;
    interpolation?: 'linear' | 'catmullrom' | 'bezier' | 'step';
    bezier_left_time?: [number, number, number];
    bezier_left_value?: [number, number, number];
    bezier_right_time?: [number, number, number];
    bezier_right_value?: [number, number, number];
    data_points: { x: number | string; y: number | string; z: number | string }[];
  }

  interface BoneAnimatorData {
    name?: string;
    type?: string;
    position?: BoneKeyframeData[];
    rotation?: BoneKeyframeData[];
    scale?: BoneKeyframeData[];
    keyframes?: BoneKeyframeData[];
  }

  interface BlockbenchAnimation {
    animators?: { effects?: EffectAnimatorData; [uuid: string]: EffectAnimatorData | BoneAnimatorData | undefined };
    name: string;
    loop: 'once' | 'hold' | 'loop';
    length: number;
    select(): void;
    getBoneAnimator?(node?: unknown): BoneAnimator | undefined;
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

  interface BlockbenchProject {
    uuid: string;
    name: string;
    save_path: string;
    export_path: string;
    saved: boolean;
    model_3d: THREE.Object3D;
    nodes_3d?: Record<string, THREE.Object3D>;
    elements?: OutlinerElement[];
    selected_elements?: OutlinerElement[];
    paradisu?: unknown;
    animations?: BlockbenchAnimation[];
    select(): void;
  }

  /** The open model, or undefined on the start screen. */
  const Project: BlockbenchProject | undefined;

  const ModelProject: {
    all: BlockbenchProject[];
  };

  /** Blockbench's `Animation`, whose name the DOM also has. */
  interface BlockbenchAnimations {
    selected: BlockbenchAnimation | null;
    all: BlockbenchAnimation[];
  }

  interface BlockbenchGroup {
    uuid: string;
    name: string;
    origin: [number, number, number];
    rotation: [number, number, number];
    mesh: THREE.Object3D;
    children: unknown[];
    select(): void;
    addTo(parent?: BlockbenchGroup): BlockbenchGroup;
    init(): BlockbenchGroup;
    createUniqueName(): void;
    openUp?(): void;
  }

  class OutlinerElement {
    constructor(data?: Record<string, any>, uuid?: string);
    uuid: string;
    name: string;
    type: string;
    title: string;
    icon: string;
    position: [number, number, number];
    rotation: [number, number, number];
    scale?: [number, number, number];
    visibility: boolean;
    locked: boolean;
    selected: boolean;
    parent: BlockbenchGroup | 'root' | undefined;
    mesh: THREE.Object3D;
    scene_object?: THREE.Object3D;
    buttons: unknown[];
    menu: Menu;
    preview_controller: {
      updateTransform(element: OutlinerElement): void;
      updateSelection(element: OutlinerElement): void;
      updateGeometry?(element: OutlinerElement): void;
      remove?(element: OutlinerElement): void;
    };
    extend(data: Record<string, any>): this;
    select(event?: unknown, isOutlinerClick?: boolean): this;
    unselect(...args: unknown[]): this;
    addTo(parent?: BlockbenchGroup | OutlinerElement): this;
    init(): this;
    remove(): void;
    createUniqueName(): void;
    sanitizeName?(): void;
    static behavior: Record<string, unknown>;
    static properties: Record<string, Property>;
    static animator?: typeof BoneAnimator;
    static types: Record<string, typeof OutlinerElement>;
    static all: OutlinerElement[];
    static selected: OutlinerElement[];
    static registerType(constructor: typeof OutlinerElement, id: string): void;
  }

  const OutlinerNode: {
    uuids: Record<string, BlockbenchGroup | OutlinerElement | undefined>;
  };

  const Outliner: {
    ROOT: 'root';
    root: unknown[];
    selected: OutlinerElement[];
    elements: OutlinerElement[];
    buttons: {
      export?: unknown;
      locked?: unknown;
      visibility?: unknown;
    };
    control_menu_group: unknown[];
  };

  class NodePreviewController {
    constructor(
      type: typeof OutlinerElement,
      methods: {
        setup(this: NodePreviewController, element: any): void;
        updateTransform?(this: NodePreviewController, element: any): void;
        updateSelection?(this: NodePreviewController, element: any): void;
        updateGeometry?(this: NodePreviewController, element: any): void;
        remove?(this: NodePreviewController, element: any): void;
      },
    );
    dispatchEvent(name: string, data: Record<string, unknown>): void;
    updateTransform?(element: any): void;
    remove?(element: any): void;
  }

  class GeneralAnimator {
    constructor(uuid?: string, animation?: BlockbenchAnimation);
    uuid: string;
    animation: BlockbenchAnimation;
    selected: boolean;
    expanded: boolean;
    muted: Record<string, boolean>;
    channels: Record<string, { name: string; mutable?: boolean; transform?: boolean; max_data_points?: number }>;
    [channel: string]: any;
    select(elementIsSelected?: boolean): this;
    addToTimeline(endOfList?: boolean): this;
    addKeyframe(data: Record<string, any>, uuid?: string): any;
    createKeyframe(value: unknown, time: number, channel: string, undo?: boolean, select?: boolean): any;
    interpolate(channel: string): number[] | undefined;
  }

  class BoneAnimator extends GeneralAnimator {
    constructor(uuid?: string, animation?: BlockbenchAnimation, name?: string);
    _name?: string;
    type: string;
    element?: OutlinerElement;
    group?: BlockbenchGroup;
    displayFrame(multiplier?: number): void;
    displayPosition(arr?: number[], multiplier?: number): this;
    displayRotation(arr?: number[], multiplier?: number): this;
    displayScale(arr?: number[], multiplier?: number): this;
  }

  const Animator: {
    open?: boolean;
    preview(): void;
  };

  const Format: {
    euler_order?: string;
  };

  const Transformer: {
    children?: (THREE.Object3D & {
      handles?: { children?: THREE.Object3D[] };
      pickers?: { children?: THREE.Object3D[] };
      handleGizmos?: Record<string, unknown>;
    })[];
  };

  function unselectAllElements(): void;
  function updateSelection(): void;

  interface BlockbenchLocator {
    uuid: string;
    name: string;
    position: [number, number, number];
    mesh?: THREE.Object3D;
  }

  const Locator: {
    all: BlockbenchLocator[];
  };

  const Group: {
    new (options?: { name?: string; origin?: [number, number, number] }): BlockbenchGroup;
    all: BlockbenchGroup[];
    selected: BlockbenchGroup | BlockbenchGroup[] | null | undefined;
    first_selected?: BlockbenchGroup | null;
  };

  const Preview: {
    selected?: {
      camera: THREE.PerspectiveCamera;
      controls?: { target: THREE.Vector3; update(): void };
      render?: () => void;
    };
  };

  const Undo: {
    initEdit(aspects: Record<string, unknown>): void;
    finishEdit(action: string): void;
  };

  class Property {
    constructor(
      target: unknown,
      type: 'string' | 'number' | 'boolean' | 'vector',
      name: string,
      options?: {
        label?: string;
        default?: string | number | boolean | number[];
        exposed?: boolean;
        condition?: ((point: { keyframe: { channel: string } }) => boolean) | (() => boolean);
        inputs?: {
          element_panel?: {
            input: FormField;
            onChange?: () => void;
          };
        };
      },
    );
    reset(instance: unknown): void;
    merge(instance: unknown, data: unknown): void;
    delete(): void;
  }

  const KeyframeDataPoint: {
    properties?: Record<string, { condition?: (point: { keyframe: { channel: string; transform?: boolean; animator?: { type?: string } } }) => boolean }>;
  };

  const EffectAnimator: {
    addChannel(channel: string, options: { name: string; mutable: boolean; max_data_points: number }): void;
    prototype: { channels: Record<string, unknown> };
  };

  const Vue: { set(target: object, key: string, value: unknown): void };

  const Modes: { animate: boolean; edit: boolean };

  /** The parts of Three.js, which Blockbench provides, that are used. */
  namespace THREE {
    const DoubleSide: number;
    const NearestFilter: number;
    const LinearFilter: number;

    class Vector3 {
      constructor(x?: number, y?: number, z?: number);
      x: number;
      y: number;
      z: number;
      set(x: number, y: number, z: number): Vector3;
      copy(from: Vector3): Vector3;
      add(v: Vector3): Vector3;
      sub(v: Vector3): Vector3;
      clone(): Vector3;
      applyQuaternion(q: Quaternion): Vector3;
      normalize(): Vector3;
      length(): number;
    }
    class Quaternion {
      x: number;
      y: number;
      z: number;
      w: number;
      copy(q: Quaternion): Quaternion;
      invert(): Quaternion;
      multiply(q: Quaternion): Quaternion;
      premultiply(q: Quaternion): Quaternion;
    }
    class Object3D {
      name: string;
      visible: boolean;
      parent: Object3D | null;
      position: Vector3;
      quaternion: Quaternion;
      rotation: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
      scale: { set(x: number, y: number, z: number): void };
      add(child: Object3D): void;
      remove(child: Object3D): void;
      getWorldPosition(into: Vector3): Vector3;
      getWorldQuaternion(into: Quaternion): Quaternion;
      worldToLocal(position: Vector3): Vector3;
      lookAt(target: Vector3): void;
    }
    class Group extends Object3D {}
    class PerspectiveCamera extends Object3D {
      constructor(fov?: number, aspect?: number, near?: number, far?: number);
      fov: number;
      aspect: number;
      updateProjectionMatrix(): void;
    }
    class Scene extends Object3D {}
    class GridHelper extends Object3D {
      constructor(size?: number, divisions?: number, color1?: number, color2?: number);
    }
    class AxesHelper extends Object3D {
      constructor(size?: number);
    }
    class WebGLRenderer {
      constructor(options?: { canvas?: unknown; antialias?: boolean; alpha?: boolean });
      setPixelRatio(ratio: number): void;
      setSize(width: number, height: number, updateStyle?: boolean): void;
      render(scene: Scene, camera: PerspectiveCamera): void;
      dispose(): void;
    }
    class ShaderMaterial {
      constructor(options: {
        uniforms?: Record<string, { value: unknown }>;
        vertexShader: string;
        fragmentShader: string;
        transparent?: boolean;
        depthWrite?: boolean;
      });
      dispose(): void;
    }
    class CanvasTexture {
      constructor(canvas: unknown);
      magFilter: number;
      minFilter: number;
      needsUpdate: boolean;
      dispose(): void;
    }
    class SpriteMaterial {
      constructor(options: { map: CanvasTexture; depthTest: boolean });
      map: CanvasTexture | null;
      dispose(): void;
    }
    class Sprite extends Object3D {
      constructor(material: SpriteMaterial);
      material: SpriteMaterial;
    }
    class BufferGeometry {
      setAttribute(name: string, attr: Float32BufferAttribute): void;
      setFromPoints(points: Vector3[]): BufferGeometry;
      dispose(): void;
    }
    class Float32BufferAttribute {
      constructor(array: Float32Array | number[], itemSize: number);
    }
    class PlaneGeometry extends BufferGeometry {
      constructor(width: number, height: number);
    }
    class SphereGeometry extends BufferGeometry {
      constructor(radius: number, widthSegments?: number, heightSegments?: number);
    }
    class MeshBasicMaterial {
      constructor(options: {
        map?: CanvasTexture;
        color?: number | string;
        transparent?: boolean;
        opacity?: number;
        side?: number;
        depthTest?: boolean;
      });
      map: CanvasTexture | null;
      dispose(): void;
    }
    class Mesh extends Object3D {
      constructor(geometry: BufferGeometry, material: MeshBasicMaterial);
      geometry: BufferGeometry;
      material: MeshBasicMaterial;
    }
    class LineBasicMaterial {
      constructor(options: { color: number | string; transparent?: boolean; opacity?: number });
      dispose(): void;
    }
    class Line extends Object3D {
      constructor(geometry: BufferGeometry, material: LineBasicMaterial);
      geometry: BufferGeometry;
      material: LineBasicMaterial;
    }
    class LineSegments extends Object3D {
      constructor(geometry: BufferGeometry, material: LineBasicMaterial);
      geometry: BufferGeometry;
      material: LineBasicMaterial;
    }
    class PointsMaterial {
      constructor(options: { size: number; vertexColors?: boolean; color?: number | string; transparent?: boolean; opacity?: number });
      dispose(): void;
    }
    class Points extends Object3D {
      constructor(geometry: BufferGeometry, material: PointsMaterial | ShaderMaterial);
      geometry: BufferGeometry;
      material: PointsMaterial | ShaderMaterial;
    }
  }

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
