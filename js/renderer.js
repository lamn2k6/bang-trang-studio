/**
 * High-DPI Canvas 2D renderer + PNG & SVG export engine for Bảng Trắng Studio.
 */

import {
  FONT_MAP,
  getCombinedBounds,
  getLocalBounds,
  getSelectionHandles,
  getStarPoints
} from './geometry.js';

const imageCache = new Map();

export function getCachedImage(src, onLoad) {
  if (!src) return null;
  let entry = imageCache.get(src);
  if (entry) {
    if (entry.loaded) return entry.img;
    if (onLoad) entry.callbacks.push(onLoad);
    return null;
  }
  const img = new Image();
  entry = { img, loaded: false, callbacks: onLoad ? [onLoad] : [] };
  imageCache.set(src, entry);
  img.onload = () => {
    entry.loaded = true;
    const cbs = entry.callbacks.splice(0);
    cbs.forEach((fn) => fn());
  };
  img.onerror = () => {
    imageCache.delete(src);
  };
  img.src = src;
  return null;
}

export function getBackgroundColors(bgStyle, theme = 'light') {
  const isDark = theme === 'dark' || bgStyle === 'dark';
  if (isDark) {
    return {
      fill: '#13161C',
      pattern: 'rgba(148, 163, 184, 0.25)',
      accentLine: 'rgba(148, 163, 184, 0.14)'
    };
  }
  return {
    fill: '#FAF9F6',
    pattern: 'rgba(100, 116, 139, 0.24)',
    accentLine: 'rgba(148, 163, 184, 0.28)'
  };
}

export function resolveInkColor(color, theme = 'light') {
  const norm = String(color || '#1E293B').trim().toLowerCase();
  if (theme === 'dark') {
    if (norm === '#1e293b' || norm === '#0f172a' || norm === '#000000' || norm === '#111827') {
      return '#F1F5F9';
    }
  } else {
    if (norm === '#ffffff' || norm === '#f8fafc' || norm === '#f1f5f9') {
      return '#1E293B';
    }
  }
  return color || (theme === 'dark' ? '#F1F5F9' : '#1E293B');
}

function applyDash(ctx, dash, strokeWidth) {
  const sw = Math.max(1, strokeWidth || 2);
  if (dash === 'dashed') {
    ctx.setLineDash([sw * 3.2, sw * 2.2]);
  } else if (dash === 'dotted') {
    ctx.setLineDash([0.5, sw * 2.4]);
  } else {
    ctx.setLineDash([]);
  }
}

function buildFontString(el) {
  const weight = el.bold ? '700' : '500';
  const style = el.italic ? 'italic' : 'normal';
  const size = el.fontSize || 20;
  const family = FONT_MAP[el.fontFamily] || FONT_MAP.sans;
  return `${style} ${weight} ${size}px ${family}`;
}

export function wrapTextLines(ctx, text, maxWidth) {
  const paragraphs = String(text || '').split('\n');
  const lines = [];
  for (const para of paragraphs) {
    if (!maxWidth || maxWidth <= 0) {
      lines.push(para);
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSmoothStroke(ctx, pts) {
  if (!pts || pts.length === 0) return;
  ctx.beginPath();
  if (pts.length === 1) {
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
    ctx.stroke();
    return;
  }
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function drawArrowHead(ctx, fromX, fromY, toX, toY, size) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  const spread = Math.PI / 6.5;
  ctx.beginPath();
  ctx.moveTo(toX - size * Math.cos(angle - spread), toY - size * Math.sin(angle - spread));
  ctx.lineTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle + spread), toY - size * Math.sin(angle + spread));
  ctx.stroke();
}

export function drawBackground(ctx, width, height, camera, bgStyle, theme = 'light') {
  const palette = getBackgroundColors(bgStyle, theme);
  ctx.fillStyle = palette.fill;
  ctx.fillRect(0, 0, width, height);

  if (bgStyle === 'blank' || bgStyle === 'dark') {
    return;
  }

  const baseStep = bgStyle === 'ruled' ? 32 : 24;
  let step = baseStep;
  // Adapt grid spacing smoothly when zoomed far out
  while (step * camera.zoom < 12) step *= 2;
  while (step * camera.zoom > 96) step /= 2;

  const worldLeft = -camera.x / camera.zoom;
  const worldTop = -camera.y / camera.zoom;
  const worldRight = (width - camera.x) / camera.zoom;
  const worldBottom = (height - camera.y) / camera.zoom;

  const startX = Math.floor(worldLeft / step) * step;
  const startY = Math.floor(worldTop / step) * step;

  ctx.save();
  if (bgStyle === 'dots') {
    ctx.fillStyle = palette.pattern;
    const dotR = Math.max(1, Math.min(2, 1.35 * camera.zoom));
    for (let x = startX; x <= worldRight; x += step) {
      const sx = x * camera.zoom + camera.x;
      for (let y = startY; y <= worldBottom; y += step) {
        const sy = y * camera.zoom + camera.y;
        ctx.beginPath();
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bgStyle === 'ruled') {
    ctx.strokeStyle = palette.accentLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = startY; y <= worldBottom; y += step) {
      const sy = Math.round(y * camera.zoom + camera.y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  } else if (bgStyle === 'grid') {
    ctx.strokeStyle = palette.accentLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= worldRight; x += step) {
      const sx = Math.round(x * camera.zoom + camera.x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = startY; y <= worldBottom; y += step) {
      const sy = Math.round(y * camera.zoom + camera.y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawElement(ctx, el, onImageLoad, editingId = null, theme = 'light') {
  ctx.save();
  const isDark = theme === 'dark';
  const baseOpacity = el.opacity ?? 1;
  ctx.globalAlpha = el.type === 'highlighter' ? baseOpacity * (isDark ? 0.42 : 0.36) : baseOpacity;

  if (el.type === 'pen' || el.type === 'highlighter') {
    ctx.strokeStyle = el.type === 'highlighter'
      ? (el.strokeColor || '#FDE047')
      : resolveInkColor(el.strokeColor, theme);
    ctx.lineWidth = el.strokeWidth || (el.type === 'highlighter' ? 18 : 3);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (el.type === 'highlighter') {
      ctx.globalCompositeOperation = isDark ? 'screen' : 'multiply';
    }
    drawSmoothStroke(ctx, el.points);
    ctx.restore();
    return;
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const sw = el.strokeWidth || 3;
    ctx.strokeStyle = resolveInkColor(el.strokeColor, theme);
    ctx.lineWidth = sw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    applyDash(ctx, el.dash, sw);

    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();

    if (el.type === 'arrow') {
      ctx.setLineDash([]);
      const headSize = Math.max(11, sw * 3.8);
      drawArrowHead(ctx, el.x1, el.y1, el.x2, el.y2, headSize);
      if (el.arrowHead === 'both') {
        drawArrowHead(ctx, el.x2, el.y2, el.x1, el.y1, headSize);
      }
    }
    ctx.restore();
    return;
  }

  // Transformable box-based elements
  const b = getLocalBounds(el);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  if (el.rotation) {
    ctx.translate(cx, cy);
    ctx.rotate(el.rotation);
    ctx.translate(-cx, -cy);
  }

  if (el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond' || el.type === 'triangle' || el.type === 'star') {
    const sw = el.strokeWidth || 3;
    ctx.strokeStyle = resolveInkColor(el.strokeColor, theme);
    ctx.lineWidth = sw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    applyDash(ctx, el.dash, sw);

    if (el.type === 'rect') {
      drawRoundedRectPath(ctx, b.x, b.y, b.w, b.h, Math.min(10, b.w * 0.12, b.h * 0.12));
    } else if (el.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
    } else if (el.type === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(cx, b.y);
      ctx.lineTo(b.x + b.w, cy);
      ctx.lineTo(cx, b.y + b.h);
      ctx.lineTo(b.x, cy);
      ctx.closePath();
    } else if (el.type === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(cx, b.y);
      ctx.lineTo(b.x + b.w, b.y + b.h);
      ctx.lineTo(b.x, b.y + b.h);
      ctx.closePath();
    } else if (el.type === 'star') {
      const pts = getStarPoints(b.x, b.y, b.w, b.h);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    }

    if (el.fillColor && el.fillColor !== 'transparent') {
      ctx.fillStyle = el.fillColor;
      ctx.fill();
    }
    if (sw > 0) {
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (el.type === 'sticky') {
    const fold = Math.min(22, b.w * 0.16, b.h * 0.16);
    const bg = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : '#FEF3C7';

    // Subtle paper drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + b.w - fold, b.y);
    ctx.lineTo(b.x + b.w, b.y + fold);
    ctx.lineTo(b.x + b.w, b.y + b.h);
    ctx.lineTo(b.x, b.y + b.h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Subtle border & dog-ear fold
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(b.x + b.w - fold, b.y);
    ctx.lineTo(b.x + b.w - fold, b.y + fold);
    ctx.lineTo(b.x + b.w, b.y + fold);
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fill();

    // Render text unless currently editing inline
    if (el.id !== editingId) {
      const pad = 16;
      const fontSize = el.fontSize || 18;
      const lineHeight = fontSize * 1.38;
      ctx.font = buildFontString(el);
      ctx.fillStyle = el.strokeColor || '#1E293B';
      ctx.textBaseline = 'top';
      ctx.textAlign = el.align || 'left';

      const maxW = Math.max(20, b.w - pad * 2);
      const lines = wrapTextLines(ctx, el.text || '', maxW);
      const startX = el.align === 'center' ? b.x + b.w / 2 : b.x + pad;

      ctx.save();
      ctx.beginPath();
      ctx.rect(b.x + 8, b.y + 8, b.w - 16, b.h - 16);
      ctx.clip();
      lines.forEach((line, idx) => {
        ctx.fillText(line, startX, b.y + pad + idx * lineHeight);
      });
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  if (el.type === 'text') {
    if (el.id !== editingId) {
      const fontSize = el.fontSize || 22;
      const lineHeight = fontSize * 1.35;
      ctx.font = buildFontString(el);
      ctx.fillStyle = resolveInkColor(el.strokeColor, theme);
      ctx.textBaseline = 'top';
      ctx.textAlign = el.align || 'left';

      const lines = String(el.text || '').split('\n');
      const startX = el.align === 'center' ? b.x + b.w / 2 : b.x;
      lines.forEach((line, idx) => {
        ctx.fillText(line, startX, b.y + idx * lineHeight);
      });
    }
    ctx.restore();
    return;
  }

  if (el.type === 'image') {
    const img = getCachedImage(el.src, onImageLoad);
    ctx.save();
    drawRoundedRectPath(ctx, b.x, b.y, b.w, b.h, 6);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, b.x, b.y, b.w, b.h);
    } else {
      ctx.fillStyle = isDark ? '#252C38' : '#E2E8F0';
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    ctx.restore();

    // Subtle crisp frame around image
    drawRoundedRectPath(ctx, b.x, b.y, b.w, b.h, 6);
    ctx.strokeStyle = isDark ? 'rgba(248, 250, 252, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
    return;
  }

  ctx.restore();
}

export function drawSelectionOverlay(ctx, selectedElements, zoom) {
  if (!selectedElements.length) return;

  ctx.save();
  const invZoom = 1 / zoom;
  const strokeW = 1.5 * invZoom;

  if (selectedElements.length === 1) {
    const el = selectedElements[0];

    if (el.type !== 'line' && el.type !== 'arrow') {
      const b = getLocalBounds(el);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;

      ctx.save();
      if (el.rotation) {
        ctx.translate(cx, cy);
        ctx.rotate(el.rotation);
        ctx.translate(-cx, -cy);
      }

      ctx.strokeStyle = el.locked ? '#94A3B8' : '#2563EB';
      ctx.lineWidth = strokeW;
      ctx.setLineDash(el.locked ? [5 * invZoom, 4 * invZoom] : []);
      ctx.strokeRect(b.x, b.y, b.w, b.h);

      // Rotation stem
      if (!el.locked && el.type !== 'pen' && el.type !== 'highlighter') {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(cx, b.y);
        ctx.lineTo(cx, b.y - 28 * invZoom);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!el.locked) {
      const handles = getSelectionHandles(el, zoom);
      const r = 4.5 * invZoom;
      for (const h of handles) {
        ctx.beginPath();
        if (h.id === 'rotate' || h.id === 'start' || h.id === 'end') {
          ctx.arc(h.x, h.y, r * 1.1, 0, Math.PI * 2);
        } else {
          ctx.rect(h.x - r, h.y - r, r * 2, r * 2);
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 1.75 * invZoom;
        ctx.strokeStyle = '#2563EB';
        ctx.stroke();
      }
    }
  } else {
    // Multi-selection combined frame
    const cb = getCombinedBounds(selectedElements);
    if (cb) {
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = strokeW;
      ctx.setLineDash([6 * invZoom, 4 * invZoom]);
      ctx.strokeRect(cb.x - 4 * invZoom, cb.y - 4 * invZoom, cb.w + 8 * invZoom, cb.h + 8 * invZoom);
      ctx.setLineDash([]);
    }
    for (const el of selectedElements) {
      const b = getLocalBounds(el);
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = 1 * invZoom;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
  }

  ctx.restore();
}

export function drawMarquee(ctx, marquee, zoom) {
  if (!marquee) return;
  const x = Math.min(marquee.x1, marquee.x2);
  const y = Math.min(marquee.y1, marquee.y2);
  const w = Math.abs(marquee.x2 - marquee.x1);
  const h = Math.abs(marquee.y2 - marquee.y1);

  ctx.save();
  ctx.fillStyle = 'rgba(37, 99, 235, 0.1)';
  ctx.strokeStyle = '#2563EB';
  ctx.lineWidth = 1.25 / zoom;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

export function drawLaserTrail(ctx, points, now, zoom) {
  if (!points || points.length < 2) return;
  const maxAge = 650;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const age = now - p1.t;
    if (age > maxAge) continue;
    const life = 1 - age / maxAge;

    // Outer soft red glow
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.strokeStyle = `rgba(239, 68, 68, ${life * 0.35})`;
    ctx.lineWidth = (12 * life) / zoom;
    ctx.stroke();

    // Inner bright core
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.strokeStyle = `rgba(255, 255, 255, ${life * 0.9})`;
    ctx.lineWidth = (3.5 * life) / zoom;
    ctx.stroke();
  }

  const head = points[points.length - 1];
  if (now - head.t < 200) {
    ctx.beginPath();
    ctx.arc(head.x, head.y, 6 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = '#EF4444';
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Exports all board elements into a crisp 2x Retina PNG Blob.
 */
export async function exportBoardToPNG(elements, bgStyle, { transparent = false, theme = 'light' } = {}) {
  const padding = 48;
  const bounds = getCombinedBounds(elements) || { x: 0, y: 0, w: 960, h: 540 };
  const width = Math.max(320, Math.ceil(bounds.w + padding * 2));
  const height = Math.max(240, Math.ceil(bounds.h + padding * 2));
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const camera = { x: -bounds.x + padding, y: -bounds.y + padding, zoom: 1 };
  if (!transparent) {
    drawBackground(ctx, width, height, camera, bgStyle, theme);
  }

  // Ensure all images are loaded before drawing
  await Promise.all(
    elements
      .filter((el) => el.type === 'image' && el.src)
      .map(
        (el) =>
          new Promise((resolve) => {
            const loaded = getCachedImage(el.src, resolve);
            if (loaded) resolve();
          })
      )
  );

  ctx.save();
  ctx.translate(camera.x, camera.y);
  for (const el of elements) {
    drawElement(ctx, el, null, null, theme);
  }
  ctx.restore();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dashToSvgAttr(dash, sw) {
  if (dash === 'dashed') return ` stroke-dasharray="${sw * 3.2} ${sw * 2.2}"`;
  if (dash === 'dotted') return ` stroke-dasharray="1 ${sw * 2.4}"`;
  return '';
}

/**
 * Exports all elements into a standalone SVG string.
 */
export function exportBoardToSVG(elements, bgStyle, theme = 'light') {
  const padding = 48;
  const bounds = getCombinedBounds(elements) || { x: 0, y: 0, w: 960, h: 540 };
  const vx = bounds.x - padding;
  const vy = bounds.y - padding;
  const vw = Math.max(320, Math.ceil(bounds.w + padding * 2));
  const vh = Math.max(240, Math.ceil(bounds.h + padding * 2));
  const bg = getBackgroundColors(bgStyle, theme).fill;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${bg}" />`
  ];

  for (const el of elements) {
    const op = el.type === 'highlighter' ? (el.opacity ?? 1) * 0.36 : (el.opacity ?? 1);
    const stroke = el.type === 'highlighter'
      ? (el.strokeColor || '#FDE047')
      : resolveInkColor(el.strokeColor, theme);
    const b = getLocalBounds(el);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const rotAttr = el.rotation
      ? ` transform="rotate(${((el.rotation * 180) / Math.PI).toFixed(2)} ${cx} ${cy})"`
      : '';

    if (el.type === 'pen' || el.type === 'highlighter') {
      const pts = el.points || [];
      if (!pts.length) continue;
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
      }
      const last = pts[pts.length - 1];
      d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
      parts.push(
        `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth || 3}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" />`
      );
    } else if (el.type === 'line' || el.type === 'arrow') {
      const sw = el.strokeWidth || 3;
      const dash = dashToSvgAttr(el.dash, sw);
      parts.push(
        `<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"${dash} opacity="${op}" />`
      );
      if (el.type === 'arrow') {
        const addHead = (fx, fy, tx, ty) => {
          const angle = Math.atan2(ty - fy, tx - fx);
          const size = Math.max(11, sw * 3.8);
          const spread = Math.PI / 6.5;
          const p1x = tx - size * Math.cos(angle - spread);
          const p1y = ty - size * Math.sin(angle - spread);
          const p2x = tx - size * Math.cos(angle + spread);
          const p2y = ty - size * Math.sin(angle + spread);
          parts.push(
            `<polyline points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" />`
          );
        };
        addHead(el.x1, el.y1, el.x2, el.y2);
        if (el.arrowHead === 'both') addHead(el.x2, el.y2, el.x1, el.y1);
      }
    } else if (el.type === 'rect') {
      const sw = el.strokeWidth || 3;
      const rx = Math.min(10, b.w * 0.12, b.h * 0.12);
      const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none';
      parts.push(
        `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dashToSvgAttr(el.dash, sw)} opacity="${op}"${rotAttr} />`
      );
    } else if (el.type === 'ellipse') {
      const sw = el.strokeWidth || 3;
      const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none';
      parts.push(
        `<ellipse cx="${cx}" cy="${cy}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dashToSvgAttr(el.dash, sw)} opacity="${op}"${rotAttr} />`
      );
    } else if (el.type === 'diamond' || el.type === 'triangle' || el.type === 'star') {
      const sw = el.strokeWidth || 3;
      const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none';
      let ptsStr = '';
      if (el.type === 'diamond') {
        ptsStr = `${cx},${b.y} ${b.x + b.w},${cy} ${cx},${b.y + b.h} ${b.x},${cy}`;
      } else if (el.type === 'triangle') {
        ptsStr = `${cx},${b.y} ${b.x + b.w},${b.y + b.h} ${b.x},${b.y + b.h}`;
      } else {
        ptsStr = getStarPoints(b.x, b.y, b.w, b.h)
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
      }
      parts.push(
        `<polygon points="${ptsStr}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"${dashToSvgAttr(el.dash, sw)} opacity="${op}"${rotAttr} />`
      );
    } else if (el.type === 'sticky') {
      const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : '#FEF3C7';
      const fontSize = el.fontSize || 18;
      const lines = String(el.text || '').split('\n');
      parts.push(`<g opacity="${op}"${rotAttr}>`);
      parts.push(
        `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="4" fill="${fill}" stroke="rgba(15,23,42,0.12)" />`
      );
      lines.forEach((line, idx) => {
        parts.push(
          `<text x="${b.x + 16}" y="${b.y + 16 + fontSize + idx * fontSize * 1.38}" font-family="sans-serif" font-size="${fontSize}" fill="${el.strokeColor || '#1E293B'}">${escapeXml(line)}</text>`
        );
      });
      parts.push('</g>');
    } else if (el.type === 'text') {
      const fontSize = el.fontSize || 22;
      const lines = String(el.text || '').split('\n');
      parts.push(`<g opacity="${op}"${rotAttr}>`);
      lines.forEach((line, idx) => {
        parts.push(
          `<text x="${b.x}" y="${b.y + fontSize + idx * fontSize * 1.35}" font-family="sans-serif" font-size="${fontSize}" font-weight="${el.bold ? '700' : '500'}" font-style="${el.italic ? 'italic' : 'normal'}" fill="${stroke}">${escapeXml(line)}</text>`
        );
      });
      parts.push('</g>');
    } else if (el.type === 'image' && el.src) {
      parts.push(
        `<image href="${escapeXml(el.src)}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" opacity="${op}"${rotAttr} />`
      );
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}
