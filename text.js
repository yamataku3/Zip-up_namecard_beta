// ===============================================================
// 文字 -> 2D ポリゴン（mm）
//   ブラウザの canvas に文字を描き、輪郭を marching squares で取り出す。
//   PC に入っているフォントなら日本語も含めて使える。
//   返すポリゴンは「名刺を表から見た」座標（X 右, Y 上, 単位 mm）。
//   穴（「A」や「あ」の内側など）も別ループとして含むので EvenOdd で塗る。
// ===============================================================

const MAX_PIXELS = 12e6;

export async function textToPolygons({
  text, font = 'sans-serif', bold = false, size = 8,
  x = 0, y = 0, lineHeight = 1.2, align = 'center',
}) {
  if (!text || !text.trim()) return [];
  const lines = text.split('\n');
  const weight = bold ? 700 : 400;

  // 解像度（px/mm）。大きすぎる canvas にならないよう調整する
  let res = 20;
  for (;;) {
    const fontStr = `${weight} ${size * res}px ${font}`;
    try { await document.fonts.load(fontStr, text); } catch { /* システムフォントはそのまま */ }

    const c = document.createElement('canvas');
    let ctx = c.getContext('2d');
    ctx.font = fontStr;
    const maxW = Math.max(1, ...lines.map(l => ctx.measureText(l).width));
    const lh = size * res * lineHeight;
    const pad = Math.ceil(size * res * 0.6) + 4;
    const W = Math.ceil(maxW + 2 * pad), H = Math.ceil(lh * lines.length + 2 * pad);
    if (W * H > MAX_PIXELS && res > 4) { res = Math.max(4, Math.floor(res * Math.sqrt(MAX_PIXELS / (W * H)))); continue; }

    c.width = W; c.height = H;
    ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = fontStr;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000';
    ctx.textAlign = align;
    const cx = W / 2, cy = H / 2;
    const lx = align === 'left' ? cx - maxW / 2 : align === 'right' ? cx + maxW / 2 : cx;
    lines.forEach((l, i) => ctx.fillText(l, lx, cy + (i - (lines.length - 1) / 2) * lh));

    const alpha = ctx.getImageData(0, 0, W, H).data;
    const loops = marchingSquares(alpha, W, H, 128)
      .map(l => simplifyLoop(l, 0.35))
      .filter(l => l.length >= 3 && Math.abs(area(l)) > 1);
    return loops.map(l => l.map(([px, py]) => [(px - cx) / res + x, -(py - cy) / res + y]));
  }
}

// ---------------------------------------------------------------
// marching squares（RGBA の alpha を閾値で 2 値化して輪郭を追う）
//   格子点 = 画素中心。外周は 0 として扱うので輪郭は必ず閉じる。
// ---------------------------------------------------------------
function marchingSquares(rgba, w, h, thr) {
  const val = (i, j) => (i < 0 || j < 0 || i >= w || j >= h) ? 0 : rgba[(j * w + i) * 4 + 3];
  const W2 = w + 2;
  // 辺 ID: 横辺 (i,j)-(i+1,j) = 2*id, 縦辺 (i,j)-(i,j+1) = 2*id+1, id = (j+1)*W2 + (i+1)
  const eid = (i, j, vert) => (((j + 1) * W2 + (i + 1)) << 1) | vert;
  const nE = (h + 2) * W2 * 2;
  const nb0 = new Int32Array(nE).fill(-1), nb1 = new Int32Array(nE).fill(-1);
  const link = (a, b) => {
    if (nb0[a] < 0) nb0[a] = b; else nb1[a] = b;
    if (nb0[b] < 0) nb0[b] = a; else nb1[b] = a;
  };
  // 各 case の線分（辺: 0=上, 1=右, 2=下, 3=左）。saddle は角を孤立させる側に統一
  const SEG = [
    [], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[0, 1], [3, 2]], [[0, 2]], [[0, 3]],
    [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 2]], [],
  ];
  for (let j = -1; j < h; j++) {
    for (let i = -1; i < w; i++) {
      const tl = val(i, j) >= thr, tr = val(i + 1, j) >= thr;
      const br = val(i + 1, j + 1) >= thr, bl = val(i, j + 1) >= thr;
      const c = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (c === 0 || c === 15) continue;
      const E = [eid(i, j, 0), eid(i + 1, j, 1), eid(i, j + 1, 0), eid(i, j, 1)];
      for (const [a, b] of SEG[c]) link(E[a], E[b]);
    }
  }
  const point = e => {
    const vert = e & 1, id = e >> 1;
    const i = (id % W2) - 1, j = Math.floor(id / W2) - 1;
    const a0 = val(i, j), a1 = vert ? val(i, j + 1) : val(i + 1, j);
    const t = (thr - a0) / (a1 - a0);
    return vert ? [i + 0.5, j + 0.5 + t] : [i + 0.5 + t, j + 0.5];
  };
  const seen = new Uint8Array(nE);
  const loops = [];
  for (let s = 0; s < nE; s++) {
    if (nb0[s] < 0 || seen[s]) continue;
    const loop = [];
    let prev = -1, cur = s;
    while (!seen[cur]) {
      seen[cur] = 1;
      loop.push(point(cur));
      const next = nb0[cur] !== prev ? nb0[cur] : nb1[cur];
      prev = cur; cur = next;
    }
    loops.push(loop);
  }
  return loops;
}

function area(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

// 閉じたループを Douglas-Peucker で間引く
function simplifyLoop(pts, tol) {
  if (pts.length < 8) return pts;
  let far = 0, best = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  const a = dp(pts.slice(0, far + 1), tol);
  const b = dp([...pts.slice(far), pts[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9;
  let idx = -1, max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  const left = dp(pts.slice(0, idx + 1), tol);
  return [...left.slice(0, -1), ...dp(pts.slice(idx), tol)];
}
