/**
 * Geometry, bounding box, transformation, and hit-testing utilities.
 */

export const FONT_MAP = {
  sans: "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif",
  hand: "'Caveat', cursive",
  serif: "'Newsreader', Georgia, serif",
  mono: "'JetBrains Mono', ui-monospace, monospace"
};

export function uid() {
  return `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function snapValue(val, step = 20) {
  return Math.round(val / step) * step;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function rotatePoint(px, py, cx, cy, angleRad) {
  if (!angleRad) return { x: px, y: py };
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos
  };
}

export function snapLineAngle(x1, y1, x2, y2, stepDeg = 15) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length < 1) return { x: x2, y: y2 };
  const angle = Math.atan2(dy, dx);
  const stepRad = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(angle / stepRad) * stepRad;
  return {
    x: x1 + Math.cos(snapped) * length,
    y: y1 + Math.sin(snapped) * length
  };
}

/**
 * Computes axis-aligned bounding box in element's unrotated local space.
 */
export function getLocalBounds(el) {
  if (el.type === 'pen' || el.type === 'highlighter') {
    const pts = el.points || [];
    if (pts.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(4, (el.strokeWidth || 3) / 2);
    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(8, maxX - minX + pad * 2),
      h: Math.max(8, maxY - minY + pad * 2)
    };
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const minX = Math.min(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxX = Math.max(el.x1, el.x2);
    const maxY = Math.max(el.y1, el.y2);
    return {
      x: minX,
      y: minY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY)
    };
  }

  // Shapes, text, sticky, image
  const x = el.w >= 0 ? el.x : el.x + el.w;
  const y = el.h >= 0 ? el.y : el.y + el.h;
  const w = Math.abs(el.w || 0);
  const h = Math.abs(el.h || 0);
  return { x, y, w: Math.max(1, w), h: Math.max(1, h) };
}

/**
 * World-space axis-aligned bounding box (accounts for rotation).
 */
export function getWorldBounds(el) {
  const b = getLocalBounds(el);
  if (!el.rotation) return b;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const corners = [
    rotatePoint(b.x, b.y, cx, cy, el.rotation),
    rotatePoint(b.x + b.w, b.y, cx, cy, el.rotation),
    rotatePoint(b.x + b.w, b.y + b.h, cx, cy, el.rotation),
    rotatePoint(b.x, b.y + b.h, cx, cy, el.rotation)
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function getCombinedBounds(elements) {
  if (!elements.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    const b = getWorldBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function boundsIntersect(a, b) {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

/**
 * Hit-test an element in world coordinates.
 */
export function hitTestElement(el, wx, wy, zoom = 1) {
  const tolerance = Math.max(8, 10 / zoom);

  if (el.type === 'pen' || el.type === 'highlighter') {
    const pts = el.points || [];
    const hitR = Math.max(tolerance, (el.strokeWidth || 3) / 2 + 5 / zoom);
    if (pts.length === 1) {
      return dist(wx, wy, pts[0].x, pts[0].y) <= hitR;
    }
    const b = getLocalBounds(el);
    if (
      wx < b.x - hitR || wx > b.x + b.w + hitR ||
      wy < b.y - hitR || wy > b.y + b.h + hitR
    ) {
      return false;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (pointToSegmentDist(wx, wy, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= hitR) {
        return true;
      }
    }
    return false;
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const hitR = Math.max(tolerance, (el.strokeWidth || 3) / 2 + 6 / zoom);
    return pointToSegmentDist(wx, wy, el.x1, el.y1, el.x2, el.y2) <= hitR;
  }

  // Transform point into local unrotated frame
  const b = getLocalBounds(el);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const p = rotatePoint(wx, wy, cx, cy, -(el.rotation || 0));

  const hasFill = el.type === 'image' || el.type === 'sticky' || el.type === 'text' ||
    (el.fillColor && el.fillColor !== 'transparent');

  if (hasFill) {
    return (
      p.x >= b.x - 4 / zoom &&
      p.x <= b.x + b.w + 4 / zoom &&
      p.y >= b.y - 4 / zoom &&
      p.y <= b.y + b.h + 4 / zoom
    );
  }

  // Hollow shapes: hit test near edges OR inside if small
  const pad = Math.max(tolerance, (el.strokeWidth || 3) / 2 + 4 / zoom);
  if (el.type === 'ellipse') {
    const rx = b.w / 2;
    const ry = b.h / 2;
    if (rx < 2 || ry < 2) return dist(p.x, p.y, cx, cy) <= pad;
    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    const r = Math.hypot(nx, ny);
    const normTol = pad / Math.min(rx, ry);
    return Math.abs(r - 1) <= Math.max(0.14, normTol);
  }

  // Rect / diamond / triangle / star edge hit test
  const inOuter =
    p.x >= b.x - pad && p.x <= b.x + b.w + pad &&
    p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  if (!inOuter) return false;

  const inInner =
    b.w > pad * 2.5 && b.h > pad * 2.5 &&
    p.x > b.x + pad && p.x < b.x + b.w - pad &&
    p.y > b.y + pad && p.y < b.y + b.h - pad;

  return !inInner;
}

/**
 * Returns interactive transform handles for a single selected element in world coords.
 */
export function getSelectionHandles(el, zoom = 1) {
  if (el.type === 'line' || el.type === 'arrow') {
    return [
      { id: 'start', x: el.x1, y: el.y1, cursor: 'grab' },
      { id: 'end', x: el.x2, y: el.y2, cursor: 'grab' }
    ];
  }

  const b = getLocalBounds(el);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const rot = el.rotation || 0;
  const rotOffset = 28 / zoom;

  const raw = [
    { id: 'nw', x: b.x, y: b.y, cursor: 'nwse-resize' },
    { id: 'ne', x: b.x + b.w, y: b.y, cursor: 'nesw-resize' },
    { id: 'se', x: b.x + b.w, y: b.y + b.h, cursor: 'nwse-resize' },
    { id: 'sw', x: b.x, y: b.y + b.h, cursor: 'nesw-resize' }
  ];

  if (el.type !== 'pen' && el.type !== 'highlighter') {
    raw.push(
      { id: 'n', x: cx, y: b.y, cursor: 'ns-resize' },
      { id: 's', x: cx, y: b.y + b.h, cursor: 'ns-resize' },
      { id: 'e', x: b.x + b.w, y: cy, cursor: 'ew-resize' },
      { id: 'w', x: b.x, y: cy, cursor: 'ew-resize' },
      { id: 'rotate', x: cx, y: b.y - rotOffset, cursor: 'grab' }
    );
  }

  return raw.map((h) => {
    const pt = rotatePoint(h.x, h.y, cx, cy, rot);
    return { ...h, x: pt.x, y: pt.y };
  });
}

export function hitTestHandles(handles, wx, wy, zoom = 1) {
  const radius = 10 / zoom;
  for (const h of handles) {
    if (dist(wx, wy, h.x, h.y) <= radius) {
      return h;
    }
  }
  return null;
}

export function translateElement(el, dx, dy) {
  if (el.type === 'pen' || el.type === 'highlighter') {
    for (const p of el.points) {
      p.x += dx;
      p.y += dy;
    }
  } else if (el.type === 'line' || el.type === 'arrow') {
    el.x1 += dx;
    el.y1 += dy;
    el.x2 += dx;
    el.y2 += dy;
  } else {
    el.x += dx;
    el.y += dy;
  }
}

export function scaleStrokeElement(el, oldBounds, newBounds) {
  const sx = oldBounds.w > 0 ? newBounds.w / oldBounds.w : 1;
  const sy = oldBounds.h > 0 ? newBounds.h / oldBounds.h : 1;
  el.points = el.points.map((p) => ({
    x: newBounds.x + (p.x - oldBounds.x) * sx,
    y: newBounds.y + (p.y - oldBounds.y) * sy
  }));
}

export function cloneElement(el) {
  const copy = JSON.parse(JSON.stringify(el));
  return copy;
}

export function getStarPoints(x, y, w, h) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const outerRx = w / 2;
  const outerRy = h / 2;
  const innerRx = outerRx * 0.42;
  const innerRy = outerRy * 0.42;
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const rx = i % 2 === 0 ? outerRx : innerRx;
    const ry = i % 2 === 0 ? outerRy : innerRy;
    pts.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry
    });
  }
  return pts;
}
