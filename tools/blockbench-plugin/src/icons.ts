/**
 * Custom monochrome Blockbench-style SVG icons (`icon-paradisu-*`) and unified panel CSS.
 * Icons use CSS `mask-image` + `background-color: currentColor` so they adapt seamlessly to every
 * Blockbench theme, hover state, and Outliner selection color — with zero emoji.
 */

export const ICON_TEXT_DISPLAY = 'icon-paradisu-text';
export const ICON_CAMERA = 'icon-paradisu-camera';
export const ICON_PARTICLE_EMITTER = 'icon-paradisu-emitter';
export const ICON_PARADISU = 'icon-paradisu-logo';

const STYLE_ID = 'paradisu-ui-styles';

function svgDataUri(svgBody: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black">${svgBody}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// Crisp "TT" glyph matching Blockbench's flat Outliner icon weight
const TEXT_DISPLAY_SVG = svgDataUri(
  '<path d="M2 5h12v3H9.5v11h-3V8H2V5zm10.5 6H22v2.6h-3.4V19h-2.7v-5.4h-3.4V11z"/>',
);

// Flat cinema camera silhouette
const CAMERA_SVG = svgDataUri(
  '<path d="M3 7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2.4l4.2-2.6A1 1 0 0 1 22 7.65v8.7a1 1 0 0 1-1.8.85L16 14.6V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
);

// Flat 4-point emitter burst with satellite particles
const PARTICLE_EMITTER_SVG = svgDataUri(
  '<path d="M12 2l2.1 6.4L20.5 10.5l-6.4 2.1L12 19l-2.1-6.4L3.5 10.5l6.4-2.1L12 2zm7 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5zM5 16l.8 1.7 1.7.8-1.7.8L5 21l-.8-1.7-1.7-.8 1.7-.8L5 16z"/>',
);

// Geometric Paradisu emblem (framed diamond)
const PARADISU_SVG = svgDataUri(
  '<path d="M12 2L2 12l10 10 10-10L12 2zm0 4.2L17.8 12 12 17.8 6.2 12 12 6.2zm0 2.8L9 12l3 3 3-3-3-3z"/>',
);

const CSS = `
i.icon-paradisu-text,
i.icon-paradisu-camera,
i.icon-paradisu-emitter,
i.icon-paradisu-logo {
  display: inline-block !important;
  width: 18px;
  height: 18px;
  min-width: 18px;
  vertical-align: middle;
  background-color: currentColor;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: 16px 16px;
  mask-size: 16px 16px;
  font-style: normal;
}
i.icon-paradisu-text { -webkit-mask-image: ${TEXT_DISPLAY_SVG}; mask-image: ${TEXT_DISPLAY_SVG}; }
i.icon-paradisu-camera { -webkit-mask-image: ${CAMERA_SVG}; mask-image: ${CAMERA_SVG}; }
i.icon-paradisu-emitter { -webkit-mask-image: ${PARTICLE_EMITTER_SVG}; mask-image: ${PARTICLE_EMITTER_SVG}; }
i.icon-paradisu-logo { -webkit-mask-image: ${PARADISU_SVG}; mask-image: ${PARADISU_SVG}; }

.paradisu-panel {
  padding: 8px;
  overflow-y: auto;
  user-select: text;
  font-size: 12px;
  color: var(--color-text);
}
.paradisu-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 6px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--color-border);
}
.paradisu-status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.paradisu-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.paradisu-camera-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  margin-bottom: 6px;
  border-radius: 3px;
  background: var(--color-back);
  border-left: 3px solid var(--color-accent);
}
.paradisu-camera-bar-label {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.paradisu-tabs {
  display: flex;
  gap: 2px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--color-border);
}
.paradisu-tab {
  flex: 1;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--color-subtle_text);
  padding: 5px 4px;
  cursor: pointer;
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}
.paradisu-tab:hover {
  color: var(--color-text);
}
.paradisu-tab.active {
  color: var(--color-text);
  border-bottom-color: var(--color-accent);
  font-weight: 600;
}
.paradisu-badge {
  background: #ef4444;
  color: #fff;
  border-radius: 8px;
  padding: 0 5px;
  font-size: 10px;
  line-height: 14px;
}
.paradisu-toolbar {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.paradisu-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  min-height: 24px;
  font-size: 11px;
  cursor: pointer;
}
.paradisu-btn-accent {
  border-color: var(--color-accent);
  font-weight: 600;
}
.paradisu-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  min-width: 24px;
  cursor: pointer;
}
.paradisu-card {
  padding: 6px 8px;
  margin-bottom: 6px;
  border: 1px solid var(--color-border);
  border-radius: 3px;
  background: var(--color-back);
}
.paradisu-card.active-tab {
  border-left: 3px solid var(--color-accent);
}
.paradisu-section-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-subtle_text);
  margin: 8px 0 4px;
}
.paradisu-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 4px;
}
.paradisu-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: var(--color-subtle_text);
}
.paradisu-field input,
.paradisu-field select,
.paradisu-field textarea {
  width: 100%;
  box-sizing: border-box;
}
.paradisu-checks {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 11px;
}
.paradisu-checks label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.paradisu-list-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--color-border);
}
.paradisu-list-row:last-child {
  border-bottom: none;
}
.paradisu-empty {
  color: var(--color-subtle_text);
  font-size: 11px;
  margin: 6px 0;
}
`;

/** Injects custom Blockbench-style icons and unified panel CSS into the document. */
export function registerIcons(): () => void {
  if (typeof document === 'undefined' || !document.head) return () => {};
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = CSS;
  return () => {
    document.getElementById(STYLE_ID)?.remove();
  };
}
