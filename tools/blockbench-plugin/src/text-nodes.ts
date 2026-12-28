/**
 * Manages 3D-rigged Text Display Group nodes in Blockbench:
 * attaches live CanvasTexture meshes to `group.mesh` at exact Minecraft scale (0.4 BB units/px)
 * and updates billboard orientations against Blockbench's viewport camera.
 */
import type { TextDisplayConfig } from '@paradisu/animation-format';
import type { FontRegistry } from './font-loader.ts';
import { renderTextDisplayCanvas } from './text-renderer.ts';

/** 1 Minecraft pixel = 1/40 block = 0.4 Blockbench units. */
const UNITS_PER_PIXEL = 0.4;

export function defaultTextDisplayConfig(): TextDisplayConfig {
  return {
    text: '<gold>Text Display',
    lineWidth: 200,
    backgroundColor: 'default',
    textOpacity: 255,
    alignment: 'center',
    shadow: false,
    seeThrough: false,
    billboard: 'fixed',
    audience: 'all',
  };
}

export function readTextConfig(group: BlockbenchGroup | null | undefined): TextDisplayConfig | undefined {
  const raw = group?.paradisu_text_display;
  if (!raw) return undefined;
  try {
    return typeof raw === 'string' ? (JSON.parse(raw) as TextDisplayConfig) : (raw as TextDisplayConfig);
  } catch {
    return undefined;
  }
}

export function writeTextConfig(group: BlockbenchGroup, config: TextDisplayConfig): void {
  group.paradisu_text_display = JSON.stringify(config);
  if (Project) Project.saved = false;
}

export class TextNodeRenderer {
  private readonly meshes = new Map<string, { mesh: THREE.Mesh; key: string; billboard: string }>();
  private readonly fonts: FontRegistry;

  constructor(fonts: FontRegistry) {
    this.fonts = fonts;
  }

  /** Syncs all Text Display group meshes in the active project. */
  sync(): void {
    if (!Project) return this.clear();
    const active = new Set<string>();
    for (const group of Group.all) {
      const cfg = readTextConfig(group);
      if (!cfg) continue;
      active.add(group.uuid);
      const key = JSON.stringify(cfg);
      const existing = this.meshes.get(group.uuid);
      if (!existing || existing.key !== key || existing.mesh.parent !== group.mesh) {
        if (existing) this.disposeEntry(group.uuid);
        const { canvas, pixelWidth, pixelHeight } = renderTextDisplayCanvas(cfg, this.fonts);
        const tex = new THREE.CanvasTexture(canvas);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearFilter;
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          side: THREE.DoubleSide,
          depthTest: !cfg.seeThrough,
        });
        const geo = new THREE.PlaneGeometry(pixelWidth * UNITS_PER_PIXEL, pixelHeight * UNITS_PER_PIXEL);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `paradisu_text_${group.uuid}`;
        group.mesh.add(mesh);
        this.meshes.set(group.uuid, { mesh, key, billboard: cfg.billboard ?? 'fixed' });
      }
      this.applyBillboard(this.meshes.get(group.uuid)!);
    }
    for (const uuid of [...this.meshes.keys()]) {
      if (!active.has(uuid)) this.disposeEntry(uuid);
    }
  }

  /** Updates billboard orientations toward the active Blockbench viewport camera. */
  updateBillboards(): void {
    this.meshes.forEach(entry => this.applyBillboard(entry));
  }

  clear(): void {
    [...this.meshes.keys()].forEach(uuid => this.disposeEntry(uuid));
  }

  private applyBillboard(entry: { mesh: THREE.Mesh; billboard: string }): void {
    if (entry.billboard === 'fixed') {
      entry.mesh.rotation.set(0, 0, 0);
      return;
    }
    const cam = Preview.selected?.camera;
    if (!cam) return;
    const camPos = new THREE.Vector3();
    cam.getWorldPosition(camPos);
    if (entry.billboard === 'center') {
      entry.mesh.lookAt(camPos);
    } else if (entry.billboard === 'vertical') {
      const selfPos = new THREE.Vector3();
      entry.mesh.getWorldPosition(selfPos);
      entry.mesh.lookAt(new THREE.Vector3(camPos.x, selfPos.y, camPos.z));
    } else if (entry.billboard === 'horizontal') {
      const selfPos = new THREE.Vector3();
      entry.mesh.getWorldPosition(selfPos);
      entry.mesh.lookAt(new THREE.Vector3(selfPos.x, camPos.y, camPos.z));
    }
  }

  private disposeEntry(uuid: string): void {
    const entry = this.meshes.get(uuid);
    if (!entry) return;
    this.meshes.delete(uuid);
    entry.mesh.parent?.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    entry.mesh.material.map?.dispose();
    entry.mesh.material.dispose();
  }
}

function selectedGroup(): BlockbenchGroup | undefined {
  if (Group.first_selected) return Group.first_selected;
  return Array.isArray(Group.selected) ? Group.selected[0] : (Group.selected ?? undefined);
}

/** Creates a new Text Display Group node in the active Blockbench project. */
export function createTextDisplayNode(name = 'text_display'): BlockbenchGroup | undefined {
  if (!Project) return undefined;
  Undo.initEdit({ outliner: true });
  const group = new Group({ name });
  group.createUniqueName();
  group.paradisu_text_display = JSON.stringify(defaultTextDisplayConfig());
  group.addTo(selectedGroup()).init();
  group.select();
  Undo.finishEdit('Add Paradisu Text Display');
  return group;
}
