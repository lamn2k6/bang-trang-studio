/**
 * Bảng Trắng Studio — Core Interactive Whiteboard Controller
 */

import {
  FONT_MAP,
  boundsIntersect,
  clamp,
  cloneElement,
  dist,
  getCombinedBounds,
  getLocalBounds,
  getSelectionHandles,
  getWorldBounds,
  hitTestElement,
  hitTestHandles,
  rotatePoint,
  scaleStrokeElement,
  snapLineAngle,
  snapValue,
  translateElement,
  uid
} from './geometry.js';

import {
  drawBackground,
  drawElement,
  drawLaserTrail,
  drawMarquee,
  drawSelectionOverlay,
  exportBoardToPNG,
  exportBoardToSVG,
  resolveInkColor
} from './renderer.js';

import {
  createEmptyBoard,
  deleteBoardById,
  downloadBlob,
  exportBoardJSON,
  getAllBoards,
  getSavedActiveBoardId,
  readFileAsDataURL,
  readFileAsText,
  saveBoard,
  setSavedActiveBoardId
} from './storage.js';

const SHAPE_TOOLS = ['rect', 'ellipse', 'diamond', 'triangle', 'star'];

const SHAPE_ICONS = {
  rect: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6.5"/>',
  diamond: '<polygon points="12 3 21 12 12 21 3 12"/>',
  triangle: '<polygon points="12 4 21 19 3 19"/>',
  star: '<polygon points="12 3 14.9 8.9 21.4 9.8 16.7 14.4 17.8 20.9 12 17.8 6.2 20.9 7.3 14.4 2.6 9.8 9.1 8.9 12 3"/>'
};

const INPUT_PREFS_KEY = 'studioboard_input_prefs';
const THEME_PREF_KEY = 'studioboard_theme';

function loadThemePref() {
  try {
    const saved = localStorage.getItem(THEME_PREF_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage restriction
  }
  return 'light';
}

function saveThemePref(theme) {
  try {
    localStorage.setItem(THEME_PREF_KEY, theme);
  } catch {
    // Ignore storage restriction
  }
}

function loadInputPrefs() {
  const defaults = {
    mode: 'touchpad',
    hoverDraw: true,
    twoTapShapes: true,
    stabilizer: 45,
    panSpeed: 1.0
  };
  try {
    const raw = localStorage.getItem(INPUT_PREFS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function saveInputPrefs() {
  try {
    localStorage.setItem(INPUT_PREFS_KEY, JSON.stringify(appState.input));
  } catch {
    // Ignore storage restriction
  }
}

const appState = {
  boards: [],
  activeBoard: null,
  theme: loadThemePref(),
  tool: 'pen',
  lastShape: 'rect',
  selectedIds: new Set(),
  editingId: null,

  // Touchpad & input preferences
  input: loadInputPrefs(),

  // Active tool defaults
  style: {
    strokeColor: '#1E293B',
    fillColor: 'transparent',
    stickyColor: '#FEF3C7',
    strokeWidth: 3,
    highlighterWidth: 20,
    highlighterColor: '#FDE047',
    dash: 'solid',
    arrowHead: 'end',
    opacity: 1,
    fontFamily: 'sans',
    fontSize: 22,
    bold: false,
    italic: false,
    align: 'left'
  },

  // History
  undoStack: [],
  redoStack: [],

  // Ephemeral interaction state
  isSpaceDown: false,
  isHoverDrawKeyDown: false,
  twoTapActive: false,
  pointerMode: null, // 'pan' | 'draw' | 'erase' | 'move' | 'resize' | 'rotate' | 'marquee' | 'laser' | 'endpoint'
  dragStartWorld: null,
  dragStartScreen: null,
  lastPointerScreen: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  cameraStart: null,
  activeDraft: null,
  stabilizedPoint: null,
  marquee: null,
  activeHandle: null,
  transformSnapshots: new Map(),
  erasedAnyInDrag: false,
  contextMenuWorld: null,

  // Multi-touch / Safari gesture state
  activeTouches: new Map(),
  pinchStart: null,
  gestureStartZoom: 1,

  // Laser pointer trail
  laserPoints: [],
  laserRaf: null,

  // Autosave timer, wheel save timer & toast timer
  saveTimer: null,
  wheelSaveTimer: null,
  toastTimer: null
};

// DOM References
const canvas = document.getElementById('board-canvas');
const ctx = canvas.getContext('2d');
const textEditorLayer = document.getElementById('text-editor-layer');
const rulerHud = document.getElementById('ruler-hud');
const dropOverlay = document.getElementById('drop-overlay');
const imageUploadInput = document.getElementById('image-upload-input');
const jsonImportInput = document.getElementById('json-import-input');

const elBoardName = document.getElementById('current-board-name');
const elBoardsList = document.getElementById('boards-list');
const elSaveIndicator = document.getElementById('save-indicator');
const elSaveText = elSaveIndicator.querySelector('.save-text');
const elZoomReset = document.getElementById('btn-zoom-reset');
const elBtnUndo = document.getElementById('btn-undo');
const elBtnRedo = document.getElementById('btn-redo');
const elInspector = document.getElementById('inspector-panel');
const elToast = document.getElementById('toast');
const elModeBanner = document.getElementById('mode-banner');
const elContextMenu = document.getElementById('context-menu');
const elCanvasHint = document.getElementById('canvas-hint');

// Popovers
const popovers = {
  boards: document.getElementById('boards-popover'),
  shapes: document.getElementById('shapes-popover'),
  bg: document.getElementById('bg-popover'),
  export: document.getElementById('export-popover'),
  touchpad: document.getElementById('touchpad-popover')
};

// ============================================================================
// Coordinate Conversion & Canvas Sizing
// ============================================================================

let dpr = window.devicePixelRatio || 1;
let viewportW = window.innerWidth;
let viewportH = window.innerHeight;

function resizeCanvas() {
  dpr = window.devicePixelRatio || 1;
  viewportW = window.innerWidth;
  viewportH = window.innerHeight;
  canvas.width = Math.floor(viewportW * dpr);
  canvas.height = Math.floor(viewportH * dpr);
  canvas.style.width = `${viewportW}px`;
  canvas.style.height = `${viewportH}px`;
  render();
}

function screenToWorld(sx, sy) {
  const cam = appState.activeBoard.camera;
  return {
    x: (sx - cam.x) / cam.zoom,
    y: (sy - cam.y) / cam.zoom
  };
}

function worldToScreen(wx, wy) {
  const cam = appState.activeBoard.camera;
  return {
    x: wx * cam.zoom + cam.x,
    y: wy * cam.zoom + cam.y
  };
}

function maybeSnap(pt) {
  if (!appState.activeBoard.snapToGrid) return pt;
  return { x: snapValue(pt.x, 24), y: snapValue(pt.y, 24) };
}

// ============================================================================
// Rendering Loop
// ============================================================================

let renderQueued = false;

function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  if (!appState.activeBoard) return;
  const board = appState.activeBoard;
  const cam = board.camera;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background
  drawBackground(ctx, viewportW, viewportH, cam, board.background, appState.theme);

  // World space transform
  ctx.save();
  ctx.translate(cam.x, cam.y);
  ctx.scale(cam.zoom, cam.zoom);

  // Committed elements
  for (const el of board.elements) {
    drawElement(ctx, el, requestRender, appState.editingId, appState.theme);
  }

  // Active draft element
  if (appState.activeDraft) {
    drawElement(ctx, appState.activeDraft, requestRender, null, appState.theme);
  }

  // Selection overlay
  if (appState.selectedIds.size > 0 && !appState.editingId) {
    const selected = getSelectedElements();
    drawSelectionOverlay(ctx, selected, cam.zoom);
  }

  // Marquee box
  if (appState.marquee) {
    drawMarquee(ctx, appState.marquee, cam.zoom);
  }

  // Laser trail
  if (appState.laserPoints.length > 0) {
    const now = performance.now();
    appState.laserPoints = appState.laserPoints.filter((p) => now - p.t < 680);
    if (appState.laserPoints.length > 0) {
      drawLaserTrail(ctx, appState.laserPoints, now, cam.zoom);
    }
  }

  ctx.restore();
  ctx.restore();
}

function startLaserLoop() {
  if (appState.laserRaf) return;
  const tick = () => {
    render();
    if (appState.laserPoints.length > 0 || appState.pointerMode === 'laser') {
      appState.laserRaf = requestAnimationFrame(tick);
    } else {
      appState.laserRaf = null;
    }
  };
  appState.laserRaf = requestAnimationFrame(tick);
}

// ============================================================================
// History (Undo / Redo) & Persistence
// ============================================================================

function pushUndoSnapshot() {
  if (!appState.activeBoard) return;
  const snapshot = JSON.stringify(appState.activeBoard.elements);
  if (appState.undoStack.length > 0 && appState.undoStack[appState.undoStack.length - 1] === snapshot) {
    return;
  }
  appState.undoStack.push(snapshot);
  if (appState.undoStack.length > 100) {
    appState.undoStack.shift();
  }
  appState.redoStack = [];
  updateHistoryButtons();
}

function undo() {
  if (!appState.undoStack.length) return;
  commitInlineEditor();
  const current = JSON.stringify(appState.activeBoard.elements);
  appState.redoStack.push(current);
  const prev = appState.undoStack.pop();
  appState.activeBoard.elements = JSON.parse(prev);
  appState.selectedIds.clear();
  updateHistoryButtons();
  updateInspectorUI();
  scheduleSave();
  requestRender();
}

function redo() {
  if (!appState.redoStack.length) return;
  commitInlineEditor();
  const current = JSON.stringify(appState.activeBoard.elements);
  appState.undoStack.push(current);
  const next = appState.redoStack.pop();
  appState.activeBoard.elements = JSON.parse(next);
  appState.selectedIds.clear();
  updateHistoryButtons();
  updateInspectorUI();
  scheduleSave();
  requestRender();
}

function updateHistoryButtons() {
  elBtnUndo.disabled = appState.undoStack.length === 0;
  elBtnRedo.disabled = appState.redoStack.length === 0;
}

function scheduleSave() {
  if (!appState.activeBoard) return;
  elSaveIndicator.classList.add('saving');
  elSaveText.textContent = 'Đang lưu...';
  clearTimeout(appState.saveTimer);
  appState.saveTimer = setTimeout(async () => {
    await saveBoard(appState.activeBoard);
    elSaveIndicator.classList.remove('saving');
    elSaveText.textContent = 'Đã lưu';
    renderBoardsList();
  }, 350);
}

// ============================================================================
// Notifications & Modals
// ============================================================================

function showToast(message) {
  elToast.textContent = message;
  elToast.classList.remove('hidden');
  clearTimeout(appState.toastTimer);
  appState.toastTimer = setTimeout(() => {
    elToast.classList.add('hidden');
  }, 2400);
}

function showModeBanner(text) {
  elModeBanner.textContent = text;
  elModeBanner.classList.remove('hidden');
}

function hideModeBanner() {
  elModeBanner.classList.add('hidden');
}

function closeContextMenu() {
  elContextMenu.classList.add('hidden');
}

function closeAllPopovers(except = null) {
  Object.entries(popovers).forEach(([key, panel]) => {
    if (key !== except && panel) {
      panel.classList.add('hidden');
    }
  });
  closeContextMenu();
}

function togglePopover(key) {
  const target = popovers[key];
  const wasHidden = target.classList.contains('hidden');
  closeAllPopovers();
  if (wasHidden) {
    if (key === 'shapes') {
      const btn = document.getElementById('tool-shape');
      const rect = btn.getBoundingClientRect();
      target.style.top = `${rect.bottom + 10}px`;
      target.style.left = `${clamp(rect.left + rect.width / 2, 180, viewportW - 180)}px`;
    }
    target.classList.remove('hidden');
  }
}

function cancelTwoTap() {
  if (!appState.twoTapActive) return;
  appState.twoTapActive = false;
  appState.activeDraft = null;
  appState.pointerMode = null;
  hideRulerHud();
  hideModeBanner();
  requestRender();
}

function syncInputPrefsUI() {
  const { mode, hoverDraw, twoTapShapes, stabilizer, panSpeed } = appState.input;
  const isTouchpad = mode === 'touchpad';

  document.getElementById('input-mode-label').textContent = isTouchpad ? 'Touchpad' : 'Chuột';
  document.getElementById('btn-touchpad').classList.toggle('active', isTouchpad);
  document.querySelectorAll('#input-mode-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.inputMode === mode);
  });

  document.getElementById('toggle-hover-draw').checked = !!hoverDraw;
  document.getElementById('toggle-two-tap').checked = !!twoTapShapes;
  document.getElementById('stabilizer-slider').value = stabilizer;
  document.getElementById('stabilizer-value').textContent = `${stabilizer}%`;
  document.getElementById('pan-speed-slider').value = panSpeed;
  document.getElementById('pan-speed-value').textContent = `${Number(panSpeed).toFixed(1)}x`;

  if (isTouchpad) {
    elCanvasHint.innerHTML =
      '<span>2 ngón trượt: kéo bảng • Chụm 2 ngón: Zoom • Giữ <kbd>W</kbd> + rê tay: vẽ không cần nhấn</span>';
  } else {
    elCanvasHint.innerHTML =
      '<span>Cuộn chuột: Zoom • Giữ <kbd>Space</kbd>: kéo bảng • <kbd>Ctrl+V</kbd> / kéo thả: chèn ảnh</span>';
  }
}

// ============================================================================
// Tool Management & Contextual Inspector
// ============================================================================

function getSelectedElements() {
  if (!appState.activeBoard) return [];
  return appState.activeBoard.elements.filter((el) => appState.selectedIds.has(el.id));
}

function setTool(toolName) {
  commitInlineEditor();
  cancelTwoTap();
  appState.tool = toolName;
  if (SHAPE_TOOLS.includes(toolName)) {
    appState.lastShape = toolName;
    const shapeBtn = document.getElementById('tool-shape');
    shapeBtn.dataset.tool = toolName;
    document.getElementById('active-shape-icon').innerHTML = SHAPE_ICONS[toolName];
    document.querySelectorAll('.shape-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.shape === toolName);
    });
  }

  if (toolName !== 'select') {
    appState.selectedIds.clear();
  }

  document.querySelectorAll('.tool-dock .tool-btn').forEach((btn) => {
    const isShapeBtn = btn.id === 'tool-shape';
    const active = isShapeBtn ? SHAPE_TOOLS.includes(toolName) : btn.dataset.tool === toolName;
    btn.classList.toggle('active', active);
  });

  updateCanvasCursor();
  updateInspectorUI();
  requestRender();
}

function updateCanvasCursor(hoverCursor = null) {
  if (appState.isSpaceDown || appState.tool === 'hand') {
    canvas.style.cursor = appState.pointerMode === 'pan' ? 'grabbing' : 'grab';
    return;
  }
  if (hoverCursor) {
    canvas.style.cursor = hoverCursor;
    return;
  }
  const map = {
    select: 'default',
    pen: 'crosshair',
    highlighter: 'crosshair',
    eraser: 'cell',
    line: 'crosshair',
    arrow: 'crosshair',
    rect: 'crosshair',
    ellipse: 'crosshair',
    diamond: 'crosshair',
    triangle: 'crosshair',
    star: 'crosshair',
    text: 'text',
    sticky: 'copy',
    laser: 'crosshair'
  };
  canvas.style.cursor = map[appState.tool] || 'default';
}

function updateInspectorUI() {
  const selected = getSelectedElements();
  const hasSelection = selected.length > 0;
  const primary = hasSelection ? selected[0] : null;
  const mode = primary ? primary.type : appState.tool;

  const hideAll = !hasSelection && (mode === 'select' || mode === 'hand' || mode === 'eraser' || mode === 'laser');
  elInspector.classList.toggle('hidden', hideAll);
  if (hideAll) return;

  const isShape = SHAPE_TOOLS.includes(mode);
  const isLine = mode === 'line' || mode === 'arrow';
  const isText = mode === 'text';
  const isSticky = mode === 'sticky';
  const isImage = mode === 'image';
  const isPen = mode === 'pen' || mode === 'highlighter';

  // Toggle sections visibility
  document.getElementById('sec-stroke-color').classList.toggle('hidden', isImage);
  document.getElementById('sec-fill-color').classList.toggle('hidden', !(isShape || isSticky));
  document.getElementById('sec-stroke-width').classList.toggle('hidden', !(isPen || isLine || isShape));
  document.getElementById('sec-stroke-style').classList.toggle('hidden', !(isLine || isShape));
  document.getElementById('sec-arrow-style').classList.toggle('hidden', mode !== 'arrow');
  document.getElementById('sec-typography').classList.toggle('hidden', !(isText || isSticky));
  document.getElementById('sec-opacity').classList.remove('hidden');
  document.getElementById('sec-selection-actions').classList.toggle('hidden', !hasSelection);

  // Labels
  document.getElementById('stroke-color-label').textContent =
    isText || isSticky ? 'Màu chữ' : mode === 'highlighter' ? 'Màu dạ quang' : 'Màu nét';
  document.getElementById('fill-color-label').textContent = isSticky ? 'Màu giấy ghi chú' : 'Màu nền';

  // Current effective values
  const strokeColor = primary
    ? primary.strokeColor
    : mode === 'highlighter'
      ? appState.style.highlighterColor
      : appState.style.strokeColor;

  const fillColor = primary
    ? primary.fillColor
    : isSticky
      ? appState.style.stickyColor
      : appState.style.fillColor;

  const strokeWidth = primary
    ? primary.strokeWidth || 3
    : mode === 'highlighter'
      ? appState.style.highlighterWidth
      : appState.style.strokeWidth;

  const dash = primary ? primary.dash || 'solid' : appState.style.dash;
  const arrowHead = primary ? primary.arrowHead || 'end' : appState.style.arrowHead;
  const opacity = primary ? primary.opacity ?? 1 : appState.style.opacity;
  const fontFamily = primary ? primary.fontFamily || 'sans' : appState.style.fontFamily;
  const fontSize = primary ? primary.fontSize || 22 : appState.style.fontSize;
  const bold = primary ? !!primary.bold : appState.style.bold;
  const italic = primary ? !!primary.italic : appState.style.italic;
  const align = primary ? primary.align || 'left' : appState.style.align;

  // Sync stroke swatches
  document.querySelectorAll('#stroke-swatches .swatch[data-color]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color.toLowerCase() === (strokeColor || '').toLowerCase());
  });
  if (strokeColor && strokeColor.startsWith('#')) {
    document.getElementById('custom-stroke-color').value = strokeColor;
  }

  // Sync fill swatches
  document.querySelectorAll('#fill-swatches .swatch[data-fill]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fill.toLowerCase() === (fillColor || 'transparent').toLowerCase());
  });
  if (fillColor && fillColor.startsWith('#')) {
    document.getElementById('custom-fill-color').value = fillColor;
  }

  // Sync stroke width
  document.getElementById('stroke-width-slider').value = strokeWidth;
  document.getElementById('stroke-width-value').textContent = `${strokeWidth} px`;
  document.querySelectorAll('#width-presets .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.width) === Number(strokeWidth));
  });

  // Sync dash
  document.querySelectorAll('#stroke-style-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dash === dash);
  });

  // Sync arrowhead
  document.querySelectorAll('#arrow-head-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.arrow === arrowHead);
  });

  // Sync typography
  document.querySelectorAll('#font-family-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.font === fontFamily);
  });
  document.getElementById('font-size-slider').value = fontSize;
  document.getElementById('font-size-value').textContent = `${fontSize} px`;
  document.getElementById('btn-bold').classList.toggle('active', bold);
  document.getElementById('btn-italic').classList.toggle('active', italic);
  document.querySelectorAll('#text-format-group .seg-btn[data-align]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.align === align);
  });

  // Sync opacity
  const pct = Math.round(opacity * 100);
  document.getElementById('opacity-slider').value = pct;
  document.getElementById('opacity-value').textContent = `${pct}%`;

  // Sync lock button label
  if (hasSelection) {
    const allLocked = selected.every((el) => el.locked);
    document.getElementById('act-lock').classList.toggle('active', allLocked);
    document.getElementById('act-lock-label').textContent = allLocked ? 'Mở khóa' : 'Khóa';
  }
}

function applyStyleChange(prop, value, recordUndo = true) {
  const selected = getSelectedElements();
  if (selected.length > 0) {
    if (recordUndo) pushUndoSnapshot();
    for (const el of selected) {
      el[prop] = value;
      if (el.type === 'text' && (prop === 'fontSize' || prop === 'fontFamily' || prop === 'bold' || prop === 'italic')) {
        recalculateTextBounds(el);
      }
    }
    scheduleSave();
    requestRender();
  }

  // Also update active tool default
  if (prop === 'strokeColor') {
    if (appState.tool === 'highlighter') appState.style.highlighterColor = value;
    else appState.style.strokeColor = value;
  } else if (prop === 'fillColor') {
    if (appState.tool === 'sticky') appState.style.stickyColor = value;
    else appState.style.fillColor = value;
  } else if (prop === 'strokeWidth') {
    if (appState.tool === 'highlighter') appState.style.highlighterWidth = value;
    else appState.style.strokeWidth = value;
  } else {
    appState.style[prop] = value;
  }

  updateInspectorUI();
}

// ============================================================================
// Inline Text & Sticky Note Editor
// ============================================================================

function recalculateTextBounds(el) {
  const fontSize = el.fontSize || 22;
  const weight = el.bold ? '700' : '500';
  const style = el.italic ? 'italic' : 'normal';
  const family = FONT_MAP[el.fontFamily] || FONT_MAP.sans;
  ctx.save();
  ctx.font = `${style} ${weight} ${fontSize}px ${family}`;
  const lines = String(el.text || '').split('\n');
  let maxW = 80;
  for (const line of lines) {
    maxW = Math.max(maxW, ctx.measureText(line).width + 12);
  }
  ctx.restore();
  el.w = Math.ceil(maxW);
  el.h = Math.ceil(Math.max(1, lines.length) * fontSize * 1.35 + 6);
}

function openInlineEditor(el, isNew = false) {
  commitInlineEditor();
  appState.editingId = el.id;
  appState.selectedIds.clear();
  appState.selectedIds.add(el.id);

  const textarea = document.createElement('textarea');
  textarea.className = el.type === 'sticky' ? 'inline-text-editor inline-sticky-editor' : 'inline-text-editor';
  textarea.value = el.text || '';
  textarea.placeholder = el.type === 'sticky' ? 'Nhập ghi chú...' : 'Nhập văn bản...';
  textarea.spellcheck = false;

  const cam = appState.activeBoard.camera;
  const pad = el.type === 'sticky' ? 16 : 0;
  const screenPos = worldToScreen(el.x + pad, el.y + pad);

  textarea.style.left = `${screenPos.x}px`;
  textarea.style.top = `${screenPos.y}px`;
  textarea.style.fontFamily = FONT_MAP[el.fontFamily] || FONT_MAP.sans;
  textarea.style.fontSize = `${(el.fontSize || 22) * cam.zoom}px`;
  textarea.style.fontWeight = el.bold ? '700' : '500';
  textarea.style.fontStyle = el.italic ? 'italic' : 'normal';
  textarea.style.color = el.type === 'sticky'
    ? (el.strokeColor || '#1E293B')
    : resolveInkColor(el.strokeColor, appState.theme);
  textarea.style.textAlign = el.align || 'left';

  if (el.type === 'sticky') {
    textarea.style.width = `${(el.w - pad * 2) * cam.zoom}px`;
    textarea.style.height = `${(el.h - pad * 2) * cam.zoom}px`;
  } else {
    textarea.style.minWidth = `${Math.max(120, el.w * cam.zoom)}px`;
  }

  const autoResize = () => {
    if (el.type !== 'sticky') {
      textarea.style.height = 'auto';
      textarea.style.width = 'auto';
      textarea.style.height = `${textarea.scrollHeight + 4}px`;
      textarea.style.width = `${Math.max(120, textarea.scrollWidth + 16)}px`;
    }
  };

  textarea.addEventListener('input', () => {
    el.text = textarea.value;
    autoResize();
  });

  textarea.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
      e.preventDefault();
      commitInlineEditor();
    }
  });

  textarea.addEventListener('blur', () => {
    commitInlineEditor();
  });

  textEditorLayer.innerHTML = '';
  textEditorLayer.appendChild(textarea);
  autoResize();
  requestAnimationFrame(() => {
    textarea.focus();
    if (!isNew) textarea.select();
  });
  requestRender();
}

function commitInlineEditor() {
  if (!appState.editingId) return;
  const id = appState.editingId;
  appState.editingId = null;
  textEditorLayer.innerHTML = '';

  const board = appState.activeBoard;
  const idx = board.elements.findIndex((e) => e.id === id);
  if (idx >= 0) {
    const el = board.elements[idx];
    if (el.type === 'text') {
      if (!el.text || !el.text.trim()) {
        board.elements.splice(idx, 1);
        appState.selectedIds.delete(id);
      } else {
        recalculateTextBounds(el);
      }
    }
    scheduleSave();
  }
  updateInspectorUI();
  requestRender();
}

// ============================================================================
// Image Insertion (Upload, Drag-Drop, Paste)
// ============================================================================

async function insertImageFiles(files, dropWorldPos = null) {
  const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
  if (!imageFiles.length) return;

  pushUndoSnapshot();
  const newIds = [];
  let offset = 0;

  for (const file of imageFiles) {
    try {
      const dataUrl = await readFileAsDataURL(file);
      const dims = await loadImageDimensions(dataUrl);
      const maxDim = 480;
      let w = dims.w;
      let h = dims.h;
      if (w > maxDim || h > maxDim) {
        const ratio = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }

      const center = dropWorldPos || screenToWorld(viewportW / 2, viewportH / 2);
      const el = {
        id: uid(),
        type: 'image',
        x: Math.round(center.x - w / 2 + offset),
        y: Math.round(center.y - h / 2 + offset),
        w,
        h,
        naturalW: dims.w,
        naturalH: dims.h,
        src: dataUrl,
        opacity: 1,
        rotation: 0,
        locked: false
      };
      appState.activeBoard.elements.push(el);
      newIds.push(el.id);
      offset += 28;
    } catch {
      showToast('Không thể đọc file ảnh này');
    }
  }

  if (newIds.length > 0) {
    setTool('select');
    appState.selectedIds = new Set(newIds);
    updateInspectorUI();
    scheduleSave();
    requestRender();
    showToast(newIds.length > 1 ? `Đã chèn ${newIds.length} hình ảnh` : 'Đã chèn hình ảnh lên bảng');
  }
}

function loadImageDimensions(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 });
    img.onerror = reject;
    img.src = src;
  });
}

// ============================================================================
// Pointer & Drawing Engine
// ============================================================================

function findTopElementAt(wx, wy) {
  const els = appState.activeBoard.elements;
  const zoom = appState.activeBoard.camera.zoom;
  for (let i = els.length - 1; i >= 0; i--) {
    if (hitTestElement(els[i], wx, wy, zoom)) {
      return els[i];
    }
  }
  return null;
}

function showRulerHud(screenX, screenY, x1, y1, x2, y2) {
  const length = Math.round(dist(x1, y1, x2, y2));
  const deg = Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI);
  rulerHud.textContent = `${length} px • ${deg}°`;
  rulerHud.style.left = `${clamp(screenX + 16, 12, viewportW - 140)}px`;
  rulerHud.style.top = `${clamp(screenY - 34, 68, viewportH - 60)}px`;
  rulerHud.classList.remove('hidden');
}

function hideRulerHud() {
  rulerHud.classList.add('hidden');
}

function createTextElementAt(world) {
  pushUndoSnapshot();
  const snapped = maybeSnap(world);
  const el = {
    id: uid(),
    type: 'text',
    x: snapped.x,
    y: snapped.y - (appState.style.fontSize || 22) * 0.5,
    w: 140,
    h: 34,
    text: '',
    strokeColor: appState.style.strokeColor,
    fontFamily: appState.style.fontFamily,
    fontSize: appState.style.fontSize,
    bold: appState.style.bold,
    italic: appState.style.italic,
    align: appState.style.align,
    opacity: appState.style.opacity,
    rotation: 0,
    locked: false
  };
  appState.activeBoard.elements.push(el);
  openInlineEditor(el, true);
}

function createStickyElementAt(world) {
  pushUndoSnapshot();
  const w = 220;
  const h = 190;
  const snapped = maybeSnap(world);
  const el = {
    id: uid(),
    type: 'sticky',
    x: Math.round(snapped.x - w / 2),
    y: Math.round(snapped.y - h / 2),
    w,
    h,
    text: '',
    strokeColor: '#1E293B',
    fillColor: appState.style.stickyColor || '#FEF3C7',
    fontFamily: appState.style.fontFamily === 'sans' ? 'hand' : appState.style.fontFamily,
    fontSize: 22,
    bold: false,
    italic: false,
    align: 'left',
    opacity: 1,
    rotation: 0,
    locked: false
  };
  appState.activeBoard.elements.push(el);
  openInlineEditor(el, true);
}

function startInteractionAt({ sx, sy, button = 0, shiftKey = false }) {
  closeAllPopovers();
  if (appState.editingId) {
    commitInlineEditor();
  }

  const world = screenToWorld(sx, sy);

  // If currently in 2-Tap shape/line drawing mode, second tap completes it cleanly!
  if (appState.twoTapActive && appState.activeDraft) {
    moveInteractionAt({ sx, sy, shiftKey });
    appState.twoTapActive = false;
    hideModeBanner();
    endInteractionAt({ sx, sy, fromTwoTapComplete: true });
    return;
  }

  appState.dragStartScreen = { x: sx, y: sy };
  appState.dragStartWorld = world;
  appState.stabilizedPoint = null;

  // Middle click, Space+drag, or Hand tool => Pan
  if (button === 1 || appState.isSpaceDown || appState.tool === 'hand') {
    appState.pointerMode = 'pan';
    appState.cameraStart = { ...appState.activeBoard.camera };
    updateCanvasCursor('grabbing');
    return;
  }

  // Laser pointer
  if (appState.tool === 'laser') {
    appState.pointerMode = 'laser';
    appState.laserPoints = [{ x: world.x, y: world.y, t: performance.now() }];
    startLaserLoop();
    return;
  }

  // Eraser
  if (appState.tool === 'eraser') {
    appState.pointerMode = 'erase';
    appState.erasedAnyInDrag = false;
    eraseAtPoint(world.x, world.y);
    return;
  }

  // Select / Move / Resize / Rotate / Marquee
  if (appState.tool === 'select') {
    const selected = getSelectedElements();
    // 1. Check active handles if single unlocked item selected
    if (selected.length === 1 && !selected[0].locked) {
      const handles = getSelectionHandles(selected[0], appState.activeBoard.camera.zoom);
      const hitHandle = hitTestHandles(handles, world.x, world.y, appState.activeBoard.camera.zoom);
      if (hitHandle) {
        appState.activeHandle = hitHandle.id;
        appState.transformSnapshots = new Map([[selected[0].id, cloneElement(selected[0])]]);
        if (hitHandle.id === 'rotate') {
          appState.pointerMode = 'rotate';
        } else if (hitHandle.id === 'start' || hitHandle.id === 'end') {
          appState.pointerMode = 'endpoint';
        } else {
          appState.pointerMode = 'resize';
        }
        return;
      }
    }

    // 2. Hit test elements
    const hitEl = findTopElementAt(world.x, world.y);
    if (hitEl) {
      if (shiftKey) {
        if (appState.selectedIds.has(hitEl.id)) appState.selectedIds.delete(hitEl.id);
        else appState.selectedIds.add(hitEl.id);
      } else if (!appState.selectedIds.has(hitEl.id)) {
        appState.selectedIds = new Set([hitEl.id]);
      }

      const currentSel = getSelectedElements();
      const movable = currentSel.filter((el) => !el.locked);
      if (movable.length > 0) {
        appState.pointerMode = 'move';
        appState.transformSnapshots = new Map(movable.map((el) => [el.id, cloneElement(el)]));
      }
      updateInspectorUI();
      requestRender();
      return;
    }

    // 3. Empty canvas => start marquee selection
    if (!shiftKey) {
      appState.selectedIds.clear();
    }
    appState.pointerMode = 'marquee';
    appState.marquee = { x1: world.x, y1: world.y, x2: world.x, y2: world.y };
    updateInspectorUI();
    requestRender();
    return;
  }

  // Text Tool
  if (appState.tool === 'text') {
    createTextElementAt(world);
    return;
  }

  // Sticky Note Tool
  if (appState.tool === 'sticky') {
    createStickyElementAt(world);
    return;
  }

  // Freehand Pen & Highlighter
  if (appState.tool === 'pen' || appState.tool === 'highlighter') {
    appState.pointerMode = 'draw';
    const isHL = appState.tool === 'highlighter';
    appState.stabilizedPoint = { x: world.x, y: world.y };
    appState.activeDraft = {
      id: uid(),
      type: appState.tool,
      points: [{ x: world.x, y: world.y }],
      strokeColor: isHL ? appState.style.highlighterColor : appState.style.strokeColor,
      strokeWidth: isHL ? appState.style.highlighterWidth : appState.style.strokeWidth,
      opacity: appState.style.opacity,
      locked: false
    };
    requestRender();
    return;
  }

  // Line & Arrow
  if (appState.tool === 'line' || appState.tool === 'arrow') {
    appState.pointerMode = 'draw';
    const start = maybeSnap(world);
    appState.activeDraft = {
      id: uid(),
      type: appState.tool,
      x1: start.x,
      y1: start.y,
      x2: start.x,
      y2: start.y,
      strokeColor: appState.style.strokeColor,
      strokeWidth: appState.style.strokeWidth,
      dash: appState.style.dash,
      arrowHead: appState.style.arrowHead,
      opacity: appState.style.opacity,
      locked: false
    };
    requestRender();
    return;
  }

  // Shapes
  if (SHAPE_TOOLS.includes(appState.tool)) {
    appState.pointerMode = 'draw';
    const start = maybeSnap(world);
    appState.activeDraft = {
      id: uid(),
      type: appState.tool,
      x: start.x,
      y: start.y,
      w: 1,
      h: 1,
      strokeColor: appState.style.strokeColor,
      fillColor: appState.style.fillColor,
      strokeWidth: appState.style.strokeWidth,
      dash: appState.style.dash,
      opacity: appState.style.opacity,
      rotation: 0,
      locked: false
    };
    requestRender();
  }
}

function eraseAtPoint(wx, wy) {
  const els = appState.activeBoard.elements;
  const zoom = appState.activeBoard.camera.zoom;
  for (let i = els.length - 1; i >= 0; i--) {
    if (!els[i].locked && hitTestElement(els[i], wx, wy, zoom)) {
      if (!appState.erasedAnyInDrag) {
        pushUndoSnapshot();
        appState.erasedAnyInDrag = true;
      }
      appState.selectedIds.delete(els[i].id);
      els.splice(i, 1);
      scheduleSave();
      requestRender();
      break;
    }
  }
}

function moveInteractionAt({ sx, sy, shiftKey = false }) {
  const world = screenToWorld(sx, sy);

  // Hover cursor feedback when idle in select mode
  if (!appState.pointerMode) {
    if (appState.tool === 'select' && !appState.isSpaceDown) {
      const selected = getSelectedElements();
      if (selected.length === 1 && !selected[0].locked) {
        const handles = getSelectionHandles(selected[0], appState.activeBoard.camera.zoom);
        const h = hitTestHandles(handles, world.x, world.y, appState.activeBoard.camera.zoom);
        if (h) {
          updateCanvasCursor(h.cursor);
          return;
        }
      }
      const hit = findTopElementAt(world.x, world.y);
      updateCanvasCursor(hit ? (hit.locked ? 'not-allowed' : 'move') : 'default');
    }
    return;
  }

  if (appState.pointerMode === 'pan') {
    const dx = sx - appState.dragStartScreen.x;
    const dy = sy - appState.dragStartScreen.y;
    appState.activeBoard.camera.x = appState.cameraStart.x + dx;
    appState.activeBoard.camera.y = appState.cameraStart.y + dy;
    requestRender();
    return;
  }

  if (appState.pointerMode === 'laser') {
    appState.laserPoints.push({ x: world.x, y: world.y, t: performance.now() });
    startLaserLoop();
    return;
  }

  if (appState.pointerMode === 'erase') {
    eraseAtPoint(world.x, world.y);
    return;
  }

  if (appState.pointerMode === 'marquee') {
    appState.marquee.x2 = world.x;
    appState.marquee.y2 = world.y;
    const box = {
      x: Math.min(appState.marquee.x1, appState.marquee.x2),
      y: Math.min(appState.marquee.y1, appState.marquee.y2),
      w: Math.abs(appState.marquee.x2 - appState.marquee.x1),
      h: Math.abs(appState.marquee.y2 - appState.marquee.y1)
    };
    appState.selectedIds.clear();
    for (const el of appState.activeBoard.elements) {
      if (boundsIntersect(box, getWorldBounds(el))) {
        appState.selectedIds.add(el.id);
      }
    }
    requestRender();
    return;
  }

  if (appState.pointerMode === 'move') {
    let dx = world.x - appState.dragStartWorld.x;
    let dy = world.y - appState.dragStartWorld.y;
    if (shiftKey) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    for (const [id, orig] of appState.transformSnapshots.entries()) {
      const target = appState.activeBoard.elements.find((el) => el.id === id);
      if (!target) continue;
      const copy = cloneElement(orig);
      translateElement(copy, dx, dy);
      Object.assign(target, copy);
    }
    requestRender();
    return;
  }

  if (appState.pointerMode === 'endpoint') {
    const [id, orig] = Array.from(appState.transformSnapshots.entries())[0];
    const target = appState.activeBoard.elements.find((el) => el.id === id);
    if (!target) return;
    let pt = maybeSnap(world);
    if (appState.activeHandle === 'start') {
      if (shiftKey) pt = snapLineAngle(orig.x2, orig.y2, pt.x, pt.y);
      target.x1 = pt.x;
      target.y1 = pt.y;
    } else {
      if (shiftKey) pt = snapLineAngle(orig.x1, orig.y1, pt.x, pt.y);
      target.x2 = pt.x;
      target.y2 = pt.y;
    }
    showRulerHud(sx, sy, target.x1, target.y1, target.x2, target.y2);
    requestRender();
    return;
  }

  if (appState.pointerMode === 'rotate') {
    const [id, orig] = Array.from(appState.transformSnapshots.entries())[0];
    const target = appState.activeBoard.elements.find((el) => el.id === id);
    if (!target) return;
    const b = getLocalBounds(orig);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    let angle = Math.atan2(world.y - cy, world.x - cx) + Math.PI / 2;
    if (shiftKey) {
      const step = (15 * Math.PI) / 180;
      angle = Math.round(angle / step) * step;
    }
    target.rotation = angle;
    requestRender();
    return;
  }

  if (appState.pointerMode === 'resize') {
    const [id, orig] = Array.from(appState.transformSnapshots.entries())[0];
    const target = appState.activeBoard.elements.find((el) => el.id === id);
    if (!target) return;

    const ob = getLocalBounds(orig);
    const cx = ob.x + ob.w / 2;
    const cy = ob.y + ob.h / 2;
    const rot = orig.rotation || 0;
    const localPt = rotatePoint(world.x, world.y, cx, cy, -rot);

    let left = ob.x;
    let top = ob.y;
    let right = ob.x + ob.w;
    let bottom = ob.y + ob.h;
    const h = appState.activeHandle;

    if (h.includes('w')) left = Math.min(right - 16, localPt.x);
    if (h.includes('e')) right = Math.max(left + 16, localPt.x);
    if (h.includes('n')) top = Math.min(bottom - 16, localPt.y);
    if (h.includes('s')) bottom = Math.max(top + 16, localPt.y);

    let newW = right - left;
    let newH = bottom - top;

    // Preserve aspect ratio for images on corner handles (or any shape when Shift is pressed)
    const isCorner = h.length === 2;
    const lockAspect = (orig.type === 'image' && isCorner && !shiftKey) || (orig.type !== 'image' && isCorner && shiftKey);
    if (lockAspect && ob.h > 0) {
      const ratio = ob.w / ob.h;
      if (newW / newH > ratio) {
        newH = newW / ratio;
        if (h.includes('n')) top = bottom - newH;
        else bottom = top + newH;
      } else {
        newW = newH * ratio;
        if (h.includes('w')) left = right - newW;
        else right = left + newW;
      }
    }

    if (orig.type === 'pen' || orig.type === 'highlighter') {
      const copy = cloneElement(orig);
      scaleStrokeElement(copy, ob, { x: left, y: top, w: newW, h: newH });
      target.points = copy.points;
    } else {
      target.x = left;
      target.y = top;
      target.w = newW;
      target.h = newH;
    }
    requestRender();
    return;
  }

  // Active Drawing Draft
  if (appState.pointerMode === 'draw' && appState.activeDraft) {
    const draft = appState.activeDraft;

    if (draft.type === 'pen' || draft.type === 'highlighter') {
      let nextX = world.x;
      let nextY = world.y;
      const stab = clamp(appState.input.stabilizer || 0, 0, 85);
      if (stab > 0 && appState.stabilizedPoint) {
        const alpha = 1 - (stab / 100) * 0.82;
        nextX = appState.stabilizedPoint.x + (world.x - appState.stabilizedPoint.x) * alpha;
        nextY = appState.stabilizedPoint.y + (world.y - appState.stabilizedPoint.y) * alpha;
        appState.stabilizedPoint = { x: nextX, y: nextY };
      }
      const last = draft.points[draft.points.length - 1];
      if (dist(last.x, last.y, nextX, nextY) >= 1.6 / appState.activeBoard.camera.zoom) {
        draft.points.push({ x: nextX, y: nextY });
        requestRender();
      }
      return;
    }

    if (draft.type === 'line' || draft.type === 'arrow') {
      let end = maybeSnap(world);
      if (shiftKey) {
        end = snapLineAngle(draft.x1, draft.y1, end.x, end.y, 15);
      }
      draft.x2 = end.x;
      draft.y2 = end.y;
      showRulerHud(sx, sy, draft.x1, draft.y1, draft.x2, draft.y2);
      requestRender();
      return;
    }

    if (SHAPE_TOOLS.includes(draft.type)) {
      const cur = maybeSnap(world);
      let w = cur.x - draft.x;
      let h = cur.y - draft.y;
      if (shiftKey) {
        const size = Math.max(Math.abs(w), Math.abs(h));
        w = Math.sign(w || 1) * size;
        h = Math.sign(h || 1) * size;
      }
      draft.w = w;
      draft.h = h;
      requestRender();
    }
  }
}

function endInteractionAt({ sx = appState.lastPointerScreen.x, sy = appState.lastPointerScreen.y, fromTwoTapComplete = false } = {}) {
  if (!appState.pointerMode) return;

  // Touchpad 2-Tap mode: if user tapped (< 8px drag) with Line, Arrow, or Shape, anchor Point 1 and glide to Point 2!
  if (
    !fromTwoTapComplete &&
    !appState.isHoverDrawKeyDown &&
    appState.input.twoTapShapes &&
    appState.pointerMode === 'draw' &&
    appState.activeDraft &&
    (appState.activeDraft.type === 'line' ||
      appState.activeDraft.type === 'arrow' ||
      SHAPE_TOOLS.includes(appState.activeDraft.type)) &&
    appState.dragStartScreen &&
    dist(appState.dragStartScreen.x, appState.dragStartScreen.y, sx, sy) < 8
  ) {
    appState.twoTapActive = true;
    showModeBanner('Kẻ 2 chạm: rê ngón tay rồi chạm điểm cuối • Nhấn Esc để hủy');
    requestRender();
    return;
  }

  hideRulerHud();
  const mode = appState.pointerMode;
  appState.pointerMode = null;

  if (mode === 'pan') {
    updateCanvasCursor();
    scheduleSave();
    return;
  }

  if (mode === 'marquee') {
    appState.marquee = null;
    updateInspectorUI();
    requestRender();
    return;
  }

  if (mode === 'move' || mode === 'resize' || mode === 'rotate' || mode === 'endpoint') {
    // Only record undo if something actually moved
    let changed = false;
    for (const [id, orig] of appState.transformSnapshots.entries()) {
      const cur = appState.activeBoard.elements.find((el) => el.id === id);
      if (cur && JSON.stringify(cur) !== JSON.stringify(orig)) {
        changed = true;
        break;
      }
    }
    if (changed) {
      const beforeElements = appState.activeBoard.elements.map((el) =>
        appState.transformSnapshots.has(el.id) ? appState.transformSnapshots.get(el.id) : el
      );
      appState.undoStack.push(JSON.stringify(beforeElements));
      if (appState.undoStack.length > 100) appState.undoStack.shift();
      appState.redoStack = [];
      updateHistoryButtons();
      scheduleSave();
    }
    appState.transformSnapshots.clear();
    appState.activeHandle = null;
    requestRender();
    return;
  }

  if (mode === 'draw' && appState.activeDraft) {
    const draft = appState.activeDraft;
    appState.activeDraft = null;
    appState.stabilizedPoint = null;

    let valid = true;
    if (draft.type === 'pen' || draft.type === 'highlighter') {
      // Gently pull final point toward pointer if stabilizer was active
      if (appState.input.stabilizer > 0 && draft.points.length >= 2) {
        const endWorld = screenToWorld(sx, sy);
        const last = draft.points[draft.points.length - 1];
        if (dist(last.x, last.y, endWorld.x, endWorld.y) > 2 / appState.activeBoard.camera.zoom) {
          draft.points.push({
            x: (last.x + endWorld.x) / 2,
            y: (last.y + endWorld.y) / 2
          });
        }
      }
    } else if (draft.type === 'line' || draft.type === 'arrow') {
      valid = dist(draft.x1, draft.y1, draft.x2, draft.y2) > 4;
    } else if (SHAPE_TOOLS.includes(draft.type)) {
      // Normalize negative width/height
      if (draft.w < 0) {
        draft.x += draft.w;
        draft.w = Math.abs(draft.w);
      }
      if (draft.h < 0) {
        draft.y += draft.h;
        draft.h = Math.abs(draft.h);
      }
      if (draft.w < 6 && draft.h < 6) {
        draft.w = 120;
        draft.h = 90;
        draft.x -= 60;
        draft.y -= 45;
      }
    }

    if (valid) {
      pushUndoSnapshot();
      appState.activeBoard.elements.push(draft);
      scheduleSave();
    }
    requestRender();
  }
}

function onPointerDown(e) {
  appState.lastPointerScreen = { x: e.clientX, y: e.clientY };

  // Support 2-finger touchscreen pinch & pan
  if (e.pointerType === 'touch') {
    appState.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (appState.activeTouches.size === 2) {
      // Cancel any in-progress single-finger stroke and switch to pinch-pan
      if (appState.pointerMode === 'draw') {
        appState.activeDraft = null;
        appState.pointerMode = null;
      }
      const pts = Array.from(appState.activeTouches.values());
      appState.pinchStart = {
        dist: dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y),
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        cam: { ...appState.activeBoard.camera }
      };
      requestRender();
      return;
    }
  }

  if (e.button === 2) return; // Handled by contextmenu
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Ignore if unavailable
  }
  startInteractionAt({
    sx: e.clientX,
    sy: e.clientY,
    button: e.button,
    shiftKey: e.shiftKey
  });
}

function onPointerMove(e) {
  appState.lastPointerScreen = { x: e.clientX, y: e.clientY };

  if (e.pointerType === 'touch' && appState.activeTouches.has(e.pointerId)) {
    appState.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (appState.activeTouches.size === 2 && appState.pinchStart) {
      const pts = Array.from(appState.activeTouches.values());
      const curDist = dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y);
      const curMidX = (pts[0].x + pts[1].x) / 2;
      const curMidY = (pts[0].y + pts[1].y) / 2;
      const scale = curDist / Math.max(10, appState.pinchStart.dist);
      const nextZoom = clamp(appState.pinchStart.cam.zoom * scale, 0.15, 4);
      const wx = (appState.pinchStart.midX - appState.pinchStart.cam.x) / appState.pinchStart.cam.zoom;
      const wy = (appState.pinchStart.midY - appState.pinchStart.cam.y) / appState.pinchStart.cam.zoom;
      appState.activeBoard.camera.zoom = nextZoom;
      appState.activeBoard.camera.x = curMidX - wx * nextZoom;
      appState.activeBoard.camera.y = curMidY - wy * nextZoom;
      updateZoomLabel();
      requestRender();
      return;
    }
  }

  moveInteractionAt({
    sx: e.clientX,
    sy: e.clientY,
    shiftKey: e.shiftKey
  });
}

function onPointerUp(e) {
  if (e.pointerType === 'touch') {
    appState.activeTouches.delete(e.pointerId);
    if (appState.activeTouches.size < 2) {
      if (appState.pinchStart) {
        appState.pinchStart = null;
        scheduleSave();
      }
    }
  }

  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {
    // Ignore if not captured
  }

  // If Hover-Draw (W) is currently held, ignore stray pointerups
  if (appState.isHoverDrawKeyDown) return;

  endInteractionAt({ sx: e.clientX, sy: e.clientY });
}

function onDoubleClick(e) {
  const world = screenToWorld(e.clientX, e.clientY);
  const hit = findTopElementAt(world.x, world.y);
  if (hit && !hit.locked && (hit.type === 'text' || hit.type === 'sticky')) {
    pushUndoSnapshot();
    openInlineEditor(hit, false);
  }
}

function onContextMenu(e) {
  e.preventDefault();
  if (appState.twoTapActive) {
    cancelTwoTap();
    return;
  }
  closeAllPopovers();
  const world = screenToWorld(e.clientX, e.clientY);
  appState.contextMenuWorld = world;

  const hit = findTopElementAt(world.x, world.y);
  if (hit) {
    if (!appState.selectedIds.has(hit.id)) {
      appState.selectedIds = new Set([hit.id]);
      updateInspectorUI();
      requestRender();
    }
  }

  const selected = getSelectedElements();
  const hasSel = selected.length > 0;
  document.getElementById('ctx-selection-group').classList.toggle('hidden', !hasSel);
  if (hasSel) {
    const allLocked = selected.every((el) => el.locked);
    document.getElementById('ctx-lock-btn').textContent = allLocked ? 'Mở khóa đối tượng' : 'Khóa vị trí';
  }

  elContextMenu.classList.remove('hidden');
  const menuW = elContextMenu.offsetWidth || 224;
  const menuH = elContextMenu.offsetHeight || 260;
  elContextMenu.style.left = `${clamp(e.clientX, 10, viewportW - menuW - 10)}px`;
  elContextMenu.style.top = `${clamp(e.clientY, 10, viewportH - menuH - 10)}px`;
}

// ============================================================================
// Zoom & Camera Controls (Touchpad Pinch + 2-Finger Pan + Safari Gestures)
// ============================================================================

function setZoom(newZoom, anchorScreenX = viewportW / 2, anchorScreenY = viewportH / 2) {
  const cam = appState.activeBoard.camera;
  const clamped = clamp(newZoom, 0.15, 4);
  const wx = (anchorScreenX - cam.x) / cam.zoom;
  const wy = (anchorScreenY - cam.y) / cam.zoom;
  cam.zoom = clamped;
  cam.x = anchorScreenX - wx * clamped;
  cam.y = anchorScreenY - wy * clamped;
  updateZoomLabel();
  requestRender();
}

function updateZoomLabel() {
  if (!appState.activeBoard) return;
  elZoomReset.textContent = `${Math.round(appState.activeBoard.camera.zoom * 100)}%`;
}

function fitToContent() {
  const els = appState.activeBoard.elements;
  if (!els.length) {
    appState.activeBoard.camera = { x: 0, y: 0, zoom: 1 };
    updateZoomLabel();
    requestRender();
    return;
  }
  const b = getCombinedBounds(els);
  const padX = 110;
  const padY = 110;
  const availW = Math.max(200, viewportW - padX * 2);
  const availH = Math.max(200, viewportH - padY * 2);
  const zoom = clamp(Math.min(availW / b.w, availH / b.h, 1.5), 0.2, 2.5);
  appState.activeBoard.camera = {
    zoom,
    x: viewportW / 2 - (b.x + b.w / 2) * zoom,
    y: viewportH / 2 - (b.y + b.h / 2) * zoom
  };
  updateZoomLabel();
  scheduleSave();
  requestRender();
}

function scheduleWheelCameraSave() {
  clearTimeout(appState.wheelSaveTimer);
  appState.wheelSaveTimer = setTimeout(() => {
    scheduleSave();
  }, 600);
}

function onWheel(e) {
  e.preventDefault();
  if (!appState.activeBoard) return;

  // Normalize wheel deltas across pixel / line / page modes
  let dx = e.deltaX;
  let dy = e.deltaY;
  if (e.deltaMode === 1) {
    dx *= 16;
    dy *= 16;
  } else if (e.deltaMode === 2) {
    dx *= 400;
    dy *= 400;
  }

  const isPinch = e.ctrlKey || e.metaKey;
  const isAltZoom = e.altKey;
  const isMouseWheelZoom = appState.input.mode === 'mouse' && !e.shiftKey;

  if (isPinch || isAltZoom || isMouseWheelZoom) {
    // Exponential continuous zoom: silky on touchpad pinch & smooth on mouse wheel
    const sensitivity = isPinch ? 0.0095 : 0.0018;
    const factor = Math.exp(-clamp(dy, -140, 140) * sensitivity);
    setZoom(appState.activeBoard.camera.zoom * factor, e.clientX, e.clientY);
  } else {
    // Smooth 2-finger touchpad pan (or Shift+wheel pan in Mouse mode)
    const speed = appState.input.panSpeed || 1;
    if (e.shiftKey && dx === 0) {
      appState.activeBoard.camera.x -= dy * speed;
    } else {
      appState.activeBoard.camera.x -= dx * speed;
      appState.activeBoard.camera.y -= dy * speed;
    }
    requestRender();
  }

  scheduleWheelCameraSave();
}

// ============================================================================
// Selection Actions (Delete, Duplicate, Layering, Lock)
// ============================================================================

function deleteSelected() {
  if (appState.selectedIds.size === 0) return;
  const board = appState.activeBoard;
  const removable = board.elements.filter((el) => appState.selectedIds.has(el.id) && !el.locked);
  if (!removable.length) {
    showToast('Đối tượng đang bị khóa');
    return;
  }
  pushUndoSnapshot();
  const removeSet = new Set(removable.map((el) => el.id));
  board.elements = board.elements.filter((el) => !removeSet.has(el.id));
  appState.selectedIds.clear();
  updateInspectorUI();
  scheduleSave();
  requestRender();
}

function duplicateSelected() {
  const selected = getSelectedElements();
  if (!selected.length) return;
  pushUndoSnapshot();
  const newIds = new Set();
  for (const el of selected) {
    const copy = cloneElement(el);
    copy.id = uid();
    copy.locked = false;
    translateElement(copy, 24, 24);
    appState.activeBoard.elements.push(copy);
    newIds.add(copy.id);
  }
  appState.selectedIds = newIds;
  updateInspectorUI();
  scheduleSave();
  requestRender();
  showToast('Đã nhân bản đối tượng');
}

function reorderSelected(direction) {
  if (appState.selectedIds.size === 0) return;
  pushUndoSnapshot();
  const els = appState.activeBoard.elements;
  const selected = els.filter((el) => appState.selectedIds.has(el.id));
  const others = els.filter((el) => !appState.selectedIds.has(el.id));
  appState.activeBoard.elements = direction === 'front' ? [...others, ...selected] : [...selected, ...others];
  scheduleSave();
  requestRender();
  showToast(direction === 'front' ? 'Đã đưa lên trên cùng' : 'Đã đưa xuống dưới cùng');
}

function toggleLockSelected() {
  const selected = getSelectedElements();
  if (!selected.length) return;
  pushUndoSnapshot();
  const nextLock = !selected.every((el) => el.locked);
  selected.forEach((el) => {
    el.locked = nextLock;
  });
  updateInspectorUI();
  scheduleSave();
  requestRender();
  showToast(nextLock ? 'Đã khóa đối tượng' : 'Đã mở khóa đối tượng');
}

// ============================================================================
// Multi-Board Management
// ============================================================================

function setTheme(nextTheme, { announce = true } = {}) {
  const normalized = nextTheme === 'dark' ? 'dark' : 'light';
  const prev = appState.theme;
  appState.theme = normalized;
  saveThemePref(normalized);

  const isDark = normalized === 'dark';
  document.body.dataset.theme = isDark ? 'dark' : 'paper';

  const moon = document.getElementById('icon-moon');
  const sun = document.getElementById('icon-sun');
  if (moon && sun) {
    moon.classList.toggle('hidden', isDark);
    sun.classList.toggle('hidden', !isDark);
  }

  document.querySelectorAll('#theme-mode-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeChoice === normalized);
  });

  // Automatically flip default pen/shape/text ink for crisp contrast
  if (isDark && appState.style.strokeColor.toLowerCase() === '#1e293b') {
    appState.style.strokeColor = '#FFFFFF';
  } else if (!isDark && appState.style.strokeColor.toLowerCase() === '#ffffff') {
    appState.style.strokeColor = '#1E293B';
  }

  updateInspectorUI();
  requestRender();
  if (announce && prev !== normalized) {
    showToast(isDark ? 'Đã bật Chế độ tối' : 'Đã chuyển sang Chế độ sáng');
  }
}

function syncBackgroundUI(bg) {
  const pattern = bg === 'dark' ? 'blank' : (bg || 'dots');
  document.querySelectorAll('.bg-option').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bg === pattern);
  });
  document.getElementById('toggle-snap').checked = !!appState.activeBoard?.snapToGrid;
}

function switchBoard(boardId) {
  commitInlineEditor();
  const target = appState.boards.find((b) => b.id === boardId);
  if (!target) return;
  if (target.background === 'dark') {
    target.background = 'blank';
  }
  appState.activeBoard = target;
  appState.selectedIds.clear();
  appState.undoStack = [];
  appState.redoStack = [];
  setSavedActiveBoardId(target.id);

  elBoardName.textContent = target.name;
  syncBackgroundUI(target.background || 'dots');
  updateZoomLabel();
  updateHistoryButtons();
  updateInspectorUI();
  renderBoardsList();
  requestRender();
}

function renderBoardsList() {
  elBoardsList.innerHTML = '';
  for (const board of appState.boards) {
    const item = document.createElement('div');
    item.className = `board-item${board.id === appState.activeBoard?.id ? ' active' : ''}`;

    const main = document.createElement('div');
    main.className = 'board-item-main';
    const nameEl = document.createElement('span');
    nameEl.className = 'board-item-name';
    nameEl.textContent = board.name;
    const metaEl = document.createElement('span');
    metaEl.className = 'board-item-meta';
    metaEl.textContent = `${board.elements?.length || 0} đối tượng`;
    main.append(nameEl, metaEl);

    main.addEventListener('click', () => {
      switchBoard(board.id);
      closeAllPopovers();
    });

    const actions = document.createElement('div');
    actions.className = 'board-item-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'board-mini-btn';
    renameBtn.type = 'button';
    renameBtn.title = 'Đổi tên bảng';
    renameBtn.innerHTML = '✎';
    renameBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = prompt('Nhập tên mới cho bảng:', board.name);
      if (next && next.trim()) {
        board.name = next.trim();
        if (board.id === appState.activeBoard.id) elBoardName.textContent = board.name;
        await saveBoard(board);
        renderBoardsList();
      }
    });

    actions.appendChild(renameBtn);

    if (appState.boards.length > 1) {
      const delBtn = document.createElement('button');
      delBtn.className = 'board-mini-btn del';
      delBtn.type = 'button';
      delBtn.title = 'Xóa bảng này';
      delBtn.innerHTML = '✕';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Xóa bảng "${board.name}"?`)) return;
        await deleteBoardById(board.id);
        appState.boards = appState.boards.filter((b) => b.id !== board.id);
        if (board.id === appState.activeBoard.id) {
          switchBoard(appState.boards[0].id);
        } else {
          renderBoardsList();
        }
        showToast('Đã xóa bảng');
      });
      actions.appendChild(delBtn);
    }

    item.append(main, actions);
    elBoardsList.appendChild(item);
  }
}

async function createNewBoard() {
  const num = appState.boards.length + 1;
  const board = createEmptyBoard(`Bảng ${num}`);
  appState.boards.unshift(board);
  await saveBoard(board);
  switchBoard(board.id);
  closeAllPopovers();
  showToast(`Đã tạo ${board.name}`);
}

// ============================================================================
// Keyboard Shortcuts
// ============================================================================

function stopHoverDraw() {
  if (!appState.isHoverDrawKeyDown) return;
  appState.isHoverDrawKeyDown = false;
  hideModeBanner();
  endInteractionAt({
    sx: appState.lastPointerScreen.x,
    sy: appState.lastPointerScreen.y
  });
}

function onKeyDown(e) {
  if (appState.editingId) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (e.code === 'Space' && !appState.isSpaceDown) {
    e.preventDefault();
    appState.isSpaceDown = true;
    updateCanvasCursor('grab');
    return;
  }

  // Touchpad Hover-Draw: hold W and glide finger across trackpad without clicking down!
  if (
    !ctrl &&
    !e.altKey &&
    key === 'w' &&
    appState.input.hoverDraw &&
    !e.repeat &&
    !appState.isHoverDrawKeyDown &&
    !appState.pointerMode
  ) {
    e.preventDefault();
    appState.isHoverDrawKeyDown = true;
    showModeBanner('Đang vẽ chạm lướt (giữ W) — rê ngón tay trên touchpad, thả W để dừng');
    startInteractionAt({
      sx: appState.lastPointerScreen.x,
      sy: appState.lastPointerScreen.y,
      button: 0,
      shiftKey: e.shiftKey
    });
    return;
  }

  if (ctrl && key === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
    return;
  }
  if ((ctrl && key === 'y') || (ctrl && e.shiftKey && key === 'z')) {
    e.preventDefault();
    redo();
    return;
  }
  if (ctrl && key === 'd') {
    e.preventDefault();
    duplicateSelected();
    return;
  }
  if (ctrl && key === 'a') {
    e.preventDefault();
    setTool('select');
    appState.selectedIds = new Set(appState.activeBoard.elements.map((el) => el.id));
    updateInspectorUI();
    requestRender();
    return;
  }
  if (ctrl && (key === '=' || key === '+')) {
    e.preventDefault();
    setZoom(appState.activeBoard.camera.zoom * 1.15);
    return;
  }
  if (ctrl && key === '-') {
    e.preventDefault();
    setZoom(appState.activeBoard.camera.zoom / 1.15);
    return;
  }
  if (ctrl && key === '0') {
    e.preventDefault();
    setZoom(1);
    return;
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (appState.selectedIds.size > 0) {
      e.preventDefault();
      deleteSelected();
    }
    return;
  }

  if (e.key === 'Escape') {
    if (appState.twoTapActive) {
      cancelTwoTap();
      return;
    }
    stopHoverDraw();
    closeAllPopovers();
    document.getElementById('shortcuts-modal').classList.add('hidden');
    document.getElementById('clear-modal').classList.add('hidden');
    appState.selectedIds.clear();
    updateInspectorUI();
    requestRender();
    return;
  }

  if (e.shiftKey && e.key === '!') {
    e.preventDefault();
    fitToContent();
    return;
  }

  if (!ctrl && !e.altKey && e.shiftKey && key === 'd') {
    e.preventDefault();
    setTheme(appState.theme === 'dark' ? 'light' : 'dark');
    return;
  }

  if (e.key === '?') {
    document.getElementById('shortcuts-modal').classList.toggle('hidden');
    return;
  }

  if (!ctrl && !e.altKey) {
    const toolMap = {
      v: 'select',
      h: 'hand',
      p: 'pen',
      m: 'highlighter',
      e: 'eraser',
      l: 'line',
      a: 'arrow',
      r: 'rect',
      o: 'ellipse',
      d: 'diamond',
      t: 'text',
      n: 'sticky',
      k: 'laser'
    };
    if (key === 'i') {
      imageUploadInput.click();
      return;
    }
    if (toolMap[key]) {
      setTool(toolMap[key]);
    }
  }
}

function onKeyUp(e) {
  if (e.code === 'Space') {
    appState.isSpaceDown = false;
    updateCanvasCursor();
  }
  if (e.key.toLowerCase() === 'w') {
    stopHoverDraw();
  }
}

// ============================================================================
// UI Event Wiring
// ============================================================================

function bindUI() {
  // Canvas events
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // macOS Safari native trackpad pinch-to-zoom events
  canvas.addEventListener(
    'gesturestart',
    (e) => {
      e.preventDefault();
      appState.gestureStartZoom = appState.activeBoard.camera.zoom;
    },
    { passive: false }
  );
  canvas.addEventListener(
    'gesturechange',
    (e) => {
      e.preventDefault();
      const anchorX = e.clientX || appState.lastPointerScreen.x;
      const anchorY = e.clientY || appState.lastPointerScreen.y;
      setZoom(appState.gestureStartZoom * e.scale, anchorX, anchorY);
    },
    { passive: false }
  );
  canvas.addEventListener(
    'gestureend',
    (e) => {
      e.preventDefault();
      scheduleWheelCameraSave();
    },
    { passive: false }
  );

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    appState.isSpaceDown = false;
    stopHoverDraw();
    updateCanvasCursor();
  });

  // Close popovers & context menu when clicking outside
  document.addEventListener('pointerdown', (e) => {
    if (
      !e.target.closest('.popover-anchor') &&
      !e.target.closest('#tool-shape') &&
      !e.target.closest('#shapes-popover') &&
      !e.target.closest('#context-menu')
    ) {
      closeAllPopovers();
    }
  });

  // Main Tool Dock
  document.querySelectorAll('.tool-dock .tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.id === 'tool-shape') {
        if (SHAPE_TOOLS.includes(appState.tool)) {
          togglePopover('shapes');
        } else {
          setTool(appState.lastShape);
          togglePopover('shapes');
        }
        return;
      }
      closeAllPopovers();
      setTool(btn.dataset.tool);
    });
  });

  // Shapes Submenu
  document.querySelectorAll('.shape-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTool(btn.dataset.shape);
      closeAllPopovers();
    });
  });

  // Image Upload Button
  document.getElementById('tool-image').addEventListener('click', () => {
    imageUploadInput.click();
  });
  imageUploadInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      insertImageFiles(e.target.files);
      imageUploadInput.value = '';
    }
  });

  // Drag & Drop Images onto Window
  let dragCounter = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dragCounter++;
      dropOverlay.classList.remove('hidden');
    }
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
    }
  });
  window.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) dropOverlay.classList.add('hidden');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.add('hidden');
    if (e.dataTransfer?.files?.length) {
      const world = screenToWorld(e.clientX, e.clientY);
      insertImageFiles(e.dataTransfer.files, world);
    }
  });

  // Paste Images from Clipboard (Ctrl+V)
  window.addEventListener('paste', (e) => {
    if (appState.editingId) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      insertImageFiles(files);
    }
  });

  // Top Right Actions
  elBtnUndo.addEventListener('click', undo);
  elBtnRedo.addEventListener('click', redo);

  document.getElementById('btn-boards').addEventListener('click', () => togglePopover('boards'));
  document.getElementById('btn-new-board').addEventListener('click', createNewBoard);
  document.getElementById('btn-theme').addEventListener('click', () => {
    setTheme(appState.theme === 'dark' ? 'light' : 'dark');
  });
  document.getElementById('btn-bg').addEventListener('click', () => togglePopover('bg'));
  document.getElementById('btn-export-menu').addEventListener('click', () => togglePopover('export'));

  // Theme Mode Segmented Control inside bg popover
  document.querySelectorAll('#theme-mode-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTheme(btn.dataset.themeChoice);
    });
  });

  // Background Pattern Options
  document.querySelectorAll('.bg-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextBg = btn.dataset.bg;
      appState.activeBoard.background = nextBg;
      syncBackgroundUI(nextBg);
      scheduleSave();
      requestRender();
    });
  });

  document.getElementById('toggle-snap').addEventListener('change', (e) => {
    appState.activeBoard.snapToGrid = e.target.checked;
    scheduleSave();
    showToast(e.target.checked ? 'Đã bật bắt dính lưới' : 'Đã tắt bắt dính lưới');
  });

  // Export & Project Actions
  document.getElementById('action-export-png').addEventListener('click', async () => {
    closeAllPopovers();
    const blob = await exportBoardToPNG(appState.activeBoard.elements, appState.activeBoard.background, {
      transparent: false,
      theme: appState.theme
    });
    const safeName = (appState.activeBoard.name || 'bang-trang').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase();
    downloadBlob(blob, `${safeName}.png`);
    showToast('Đã xuất ảnh PNG nét cao!');
  });

  document.getElementById('action-export-png-transparent').addEventListener('click', async () => {
    closeAllPopovers();
    const blob = await exportBoardToPNG(appState.activeBoard.elements, appState.activeBoard.background, {
      transparent: true,
      theme: appState.theme
    });
    const safeName = (appState.activeBoard.name || 'bang-trang').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase();
    downloadBlob(blob, `${safeName}-trong-suot.png`);
    showToast('Đã xuất ảnh PNG nền trong suốt!');
  });

  document.getElementById('action-export-svg').addEventListener('click', () => {
    closeAllPopovers();
    const svg = exportBoardToSVG(appState.activeBoard.elements, appState.activeBoard.background, appState.theme);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const safeName = (appState.activeBoard.name || 'bang-trang').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase();
    downloadBlob(blob, `${safeName}.svg`);
    showToast('Đã xuất file SVG!');
  });

  document.getElementById('action-save-json').addEventListener('click', () => {
    closeAllPopovers();
    exportBoardJSON(appState.activeBoard);
    showToast('Đã tải xuống file dự án .board.json');
  });

  document.getElementById('action-load-json').addEventListener('click', () => {
    closeAllPopovers();
    jsonImportInput.click();
  });

  jsonImportInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    jsonImportInput.value = '';
    try {
      const text = await readFileAsText(file);
      const parsed = JSON.parse(text);
      const imported = parsed.board || parsed;
      if (!Array.isArray(imported.elements)) throw new Error('Invalid');
      const board = createEmptyBoard(imported.name || file.name.replace(/\.board\.json$|\.json$/i, ''));
      board.background = imported.background || 'dots';
      board.snapToGrid = !!imported.snapToGrid;
      board.elements = imported.elements;
      appState.boards.unshift(board);
      await saveBoard(board);
      switchBoard(board.id);
      fitToContent();
      showToast(`Đã mở bảng "${board.name}"`);
    } catch {
      showToast('File dự án không hợp lệ');
    }
  });

  // Clear Board Modal
  document.getElementById('action-clear-board').addEventListener('click', () => {
    closeAllPopovers();
    document.getElementById('clear-modal').classList.remove('hidden');
  });

  document.getElementById('btn-confirm-clear').addEventListener('click', () => {
    document.getElementById('clear-modal').classList.add('hidden');
    if (!appState.activeBoard.elements.length) return;
    pushUndoSnapshot();
    appState.activeBoard.elements = [];
    appState.selectedIds.clear();
    updateInspectorUI();
    scheduleSave();
    requestRender();
    showToast('Đã xóa sạch bảng (Ctrl+Z để hoàn tác)');
  });

  // Inspector Controls
  document.querySelectorAll('#stroke-swatches .swatch[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('strokeColor', btn.dataset.color));
  });
  document.getElementById('custom-stroke-color').addEventListener('input', (e) => {
    applyStyleChange('strokeColor', e.target.value, false);
  });

  document.querySelectorAll('#fill-swatches .swatch[data-fill]').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('fillColor', btn.dataset.fill));
  });
  document.getElementById('custom-fill-color').addEventListener('input', (e) => {
    applyStyleChange('fillColor', e.target.value, false);
  });

  document.querySelectorAll('#width-presets .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('strokeWidth', Number(btn.dataset.width)));
  });
  document.getElementById('stroke-width-slider').addEventListener('input', (e) => {
    applyStyleChange('strokeWidth', Number(e.target.value), false);
  });

  document.querySelectorAll('#stroke-style-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('dash', btn.dataset.dash));
  });

  document.querySelectorAll('#arrow-head-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('arrowHead', btn.dataset.arrow));
  });

  document.querySelectorAll('#font-family-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('fontFamily', btn.dataset.font));
  });
  document.getElementById('font-size-slider').addEventListener('input', (e) => {
    applyStyleChange('fontSize', Number(e.target.value), false);
  });
  document.getElementById('btn-bold').addEventListener('click', () => {
    const sel = getSelectedElements()[0];
    const cur = sel ? !!sel.bold : appState.style.bold;
    applyStyleChange('bold', !cur);
  });
  document.getElementById('btn-italic').addEventListener('click', () => {
    const sel = getSelectedElements()[0];
    const cur = sel ? !!sel.italic : appState.style.italic;
    applyStyleChange('italic', !cur);
  });
  document.querySelectorAll('#text-format-group .seg-btn[data-align]').forEach((btn) => {
    btn.addEventListener('click', () => applyStyleChange('align', btn.dataset.align));
  });

  document.getElementById('opacity-slider').addEventListener('input', (e) => {
    applyStyleChange('opacity', Number(e.target.value) / 100, false);
  });

  // Selection Object Actions
  document.getElementById('act-front').addEventListener('click', () => reorderSelected('front'));
  document.getElementById('act-back').addEventListener('click', () => reorderSelected('back'));
  document.getElementById('act-duplicate').addEventListener('click', duplicateSelected);
  document.getElementById('act-lock').addEventListener('click', toggleLockSelected);
  document.getElementById('act-delete').addEventListener('click', deleteSelected);

  // Zoom & Help
  document.getElementById('btn-zoom-in').addEventListener('click', () => setZoom(appState.activeBoard.camera.zoom * 1.2));
  document.getElementById('btn-zoom-out').addEventListener('click', () => setZoom(appState.activeBoard.camera.zoom / 1.2));
  document.getElementById('btn-zoom-reset').addEventListener('click', () => setZoom(1));
  document.getElementById('btn-zoom-fit').addEventListener('click', fitToContent);

  // Touchpad / Input Mode Popover Controls
  document.getElementById('btn-touchpad').addEventListener('click', () => togglePopover('touchpad'));

  document.querySelectorAll('#input-mode-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.input.mode = btn.dataset.inputMode;
      saveInputPrefs();
      syncInputPrefsUI();
      showToast(
        appState.input.mode === 'touchpad'
          ? 'Chế độ Touchpad: 2 ngón trượt = kéo bảng, chụm = Zoom'
          : 'Chế độ Chuột rời: cuộn chuột = Zoom, giữ Space = kéo bảng'
      );
    });
  });

  document.getElementById('toggle-hover-draw').addEventListener('change', (e) => {
    appState.input.hoverDraw = e.target.checked;
    saveInputPrefs();
    showToast(e.target.checked ? 'Đã bật vẽ chạm lướt (giữ phím W)' : 'Đã tắt vẽ chạm lướt (W)');
  });

  document.getElementById('toggle-two-tap').addEventListener('change', (e) => {
    appState.input.twoTapShapes = e.target.checked;
    if (!e.target.checked) cancelTwoTap();
    saveInputPrefs();
    showToast(e.target.checked ? 'Đã bật kẻ 2 chạm cho thước & hình khối' : 'Đã tắt kẻ 2 chạm');
  });

  document.getElementById('stabilizer-slider').addEventListener('input', (e) => {
    appState.input.stabilizer = Number(e.target.value);
    document.getElementById('stabilizer-value').textContent = `${appState.input.stabilizer}%`;
    saveInputPrefs();
  });

  document.getElementById('pan-speed-slider').addEventListener('input', (e) => {
    appState.input.panSpeed = Number(e.target.value);
    document.getElementById('pan-speed-value').textContent = `${appState.input.panSpeed.toFixed(1)}x`;
    saveInputPrefs();
  });

  // Two-Finger Tap / Right-Click Context Menu Actions
  document.querySelectorAll('#context-menu .menu-item[data-ctx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.ctx;
      const world = appState.contextMenuWorld || screenToWorld(viewportW / 2, viewportH / 2);
      closeContextMenu();
      if (action === 'duplicate') duplicateSelected();
      else if (action === 'front') reorderSelected('front');
      else if (action === 'back') reorderSelected('back');
      else if (action === 'lock') toggleLockSelected();
      else if (action === 'delete') deleteSelected();
      else if (action === 'add-text') createTextElementAt(world);
      else if (action === 'add-sticky') createStickyElementAt(world);
      else if (action === 'add-image') imageUploadInput.click();
      else if (action === 'fit') fitToContent();
      else if (action === 'zoom-100') setZoom(1);
    });
  });

  document.getElementById('btn-shortcuts').addEventListener('click', () => {
    document.getElementById('shortcuts-modal').classList.remove('hidden');
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close).classList.add('hidden');
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });
}

// ============================================================================
// Bootstrap
// ============================================================================

async function init() {
  bindUI();
  syncInputPrefsUI();
  setTheme(appState.theme, { announce: false });
  const savedBoards = await getAllBoards();
  if (savedBoards.length > 0) {
    appState.boards = savedBoards;
  } else {
    const initial = createEmptyBoard('Bảng chính');
    appState.boards = [initial];
    await saveBoard(initial);
  }

  const savedActiveId = getSavedActiveBoardId();
  const initialBoard = appState.boards.find((b) => b.id === savedActiveId) || appState.boards[0];
  switchBoard(initialBoard.id);
  setTool('pen');
  resizeCanvas();
}

init();
