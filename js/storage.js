/**
 * IndexedDB storage layer for Bảng Trắng Studio.
 * Stores multiple boards and embedded image payloads cleanly without hitting localStorage limits.
 */

const DB_NAME = 'StudioBoardDB';
const DB_VERSION = 1;
const STORE_BOARDS = 'boards';
const META_KEY = 'studioboard_active_id';

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_BOARDS)) {
        db.createObjectStore(STORE_BOARDS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllBoards() {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOARDS, 'readonly');
      const store = tx.objectStore(STORE_BOARDS);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem('studioboard_fallback_boards');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
}

export async function saveBoard(board) {
  const payload = {
    ...board,
    updatedAt: Date.now()
  };
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOARDS, 'readwrite');
      tx.objectStore(STORE_BOARDS).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    try {
      const all = await getAllBoards();
      const idx = all.findIndex((b) => b.id === payload.id);
      if (idx >= 0) all[idx] = payload;
      else all.unshift(payload);
      localStorage.setItem('studioboard_fallback_boards', JSON.stringify(all));
      return true;
    } catch {
      return false;
    }
  }
}

export async function deleteBoardById(id) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOARDS, 'readwrite');
      tx.objectStore(STORE_BOARDS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export function getSavedActiveBoardId() {
  try {
    return localStorage.getItem(META_KEY);
  } catch {
    return null;
  }
}

export function setSavedActiveBoardId(id) {
  try {
    localStorage.setItem(META_KEY, id);
  } catch {
    // Ignore storage restriction
  }
}

export function createEmptyBoard(name = 'Bảng chính') {
  return {
    id: `board_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    background: 'dots',
    snapToGrid: false,
    camera: { x: 0, y: 0, zoom: 1 },
    elements: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportBoardJSON(board) {
  const data = {
    app: 'BangTrangStudio',
    version: 1,
    exportedAt: new Date().toISOString(),
    board: {
      name: board.name,
      background: board.background,
      snapToGrid: !!board.snapToGrid,
      elements: board.elements
    }
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const safeName = (board.name || 'bang-trang').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase();
  downloadBlob(blob, `${safeName}.board.json`);
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
