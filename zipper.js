// ===============================================================
// 名刺＋Zip-up ジッパーの生成ロジック
//   manifold-3d でブーリアン演算を行い、三角形メッシュを返す。
//   描画ライブラリ（three.js など）には依存しない。
//
//   単位: mm
//   座標系: X = 名刺の幅方向（ジッパーの走る方向）, Y = 高さ方向, Z = 上
//   ジッパーの中心線は Y = 0。下半分 = パーツ A, 上半分 = パーツ B。
// ===============================================================
import ManifoldModule from 'manifold-3d';

export const DEFAULT_PARAMS = {
  width: 91, height: 55, thickness: 1.0, radius: 3,
  zipOn: true,
  toothH: 3.0,     // 歯の高さ（Z）
  toothL: 1.7,     // 歯 1 個の長さ（X 方向）
  toothGap: 0.1,   // 隣り合う歯（A と B）の間のすき間
  engage: 3.0,     // A と B の歯が重なる幅（Y 方向）
  ballR: 1.0,      // ボール半径
  ballP: 0.7,      // ボールが歯の面から出る量
  sockClr: 0.1,    // ソケット半径 = ボール半径 + この値
  endMargin: 0,    // 名刺の左右端から歯までの余白（0 = 辺の端から端まで歯を並べる）
  printGap: 10,    // 印刷配置での A-B 間の距離
  textDepth: 0.2,  // 印字の厚み（1 層目 = 底面から）。積層ピッチに合わせる
};

let Manifold, CrossSection;

// manifold-3d（WASM）を読み込む。buildModel の前に 1 回 await すること。
export async function initZipper() {
  if (Manifold) return;
  const wasm = await ManifoldModule();
  wasm.setup();
  ({ Manifold, CrossSection } = wasm);
}

// WASM オブジェクトは明示的に delete が必要なので、作ったものを記録しておく
let trash = [];
const T = obj => (trash.push(obj), obj);
function emptyTrash() {
  for (const o of trash) o.delete();
  trash = [];
}

function arcPts(cx, cy, r, a0, a1, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function roundedRectPts(w, h, r) {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
  if (r <= 0) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const P = Math.PI;
  return [
    ...arcPts(x1 - r, y0 + r, r, -P / 2, 0),
    ...arcPts(x1 - r, y1 - r, r, 0, P / 2),
    ...arcPts(x0 + r, y1 - r, r, P / 2, P),
    ...arcPts(x0 + r, y0 + r, r, P, P * 1.5),
  ];
}

const rectPts = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// 歯 1 個（パーツ A 用）。X ∈ [0, L]、ボールは +X 面、ソケットは -X 面。
//   断面（Y-Z）: Y ∈ [-(b+2.5), b], 先端 (Y=b) の上下の角を丸める。
//   ボール・ソケット中心は Y = 0, Z = h/2。
//   列の両端の歯は、外側を向く面にボール／ソケットを付けない。
function makeTooth(p, z, L, { ball: withBall = true, socket: withSock = true } = {}) {
  const b = p.engage / 2, h = z.h;
  const rf = Math.min(1.0, h / 2 - 0.01, b + 2.5 - 0.01);
  const root = -(b + 2.5);
  const prof = [
    [root, 0],
    ...arcPts(b - rf, rf, rf, -Math.PI / 2, 0),
    ...arcPts(b - rf, h - rf, rf, 0, Math.PI / 2),
    [root, h],
  ];
  // CrossSection(Y,Z) を X 方向に押し出し: rotate([90,0,90]) で (x,y,z) -> (z,x,y)
  let tooth = T(T(T(new CrossSection([prof])).extrude(L)).rotate([90, 0, 90]));
  if (withBall) {
    const ball = T(T(Manifold.sphere(p.ballR, 32)).translate([L + p.ballP - p.ballR, 0, h / 2]));
    tooth = T(tooth.add(ball));
  }
  if (withSock) {
    const sock = T(T(Manifold.sphere(p.ballR + p.sockClr, 32)).translate([0, 0, h / 2]));
    tooth = T(tooth.subtract(sock));
  }
  return tooth;
}

// パーツ A / B の板部分の中心 Y（印字位置の目安）
export function partCenterY(params, body) {
  const p = { ...DEFAULT_PARAMS, ...params };
  if (!p.zipOn) return 0;
  const c = (p.height / 2 + p.engage / 2 + 1.5) / 2;
  return body === 'B' ? c : -c;
}

// 歯の並びを決める。A, B, A, B ... を交互に、端から端まで隙間なく並べる。
//   中間の歯は長さ L。収まりきらない余りは両端の歯に半分ずつ足して吸収する。
//   返り値: [{ x, len, owner: 'A'|'B', ball, socket }]
function layoutTeeth(p) {
  const L = p.toothL, gap = p.toothGap;
  const x0 = -p.width / 2 + p.endMargin;
  const span = p.width - 2 * p.endMargin;
  const n = Math.max(0, Math.floor((span + gap) / (L + gap)));
  if (n === 0) return [];
  if (n === 1) return [{ x: x0, len: span, owner: 'A', ball: false, socket: false }];
  const extra = (span - n * L - (n - 1) * gap) / 2; // 0 <= extra < (L + gap) / 2
  const teeth = [];
  let x = x0;
  for (let i = 0; i < n; i++) {
    const end = i === 0 || i === n - 1;
    const len = end ? L + extra : L;
    teeth.push({ x, len, owner: i % 2 === 0 ? 'A' : 'B', ball: i < n - 1, socket: i > 0 });
    x += len + gap;
  }
  return teeth;
}

// パーツ A（下半分, Y < 0）を作る。B は A を Y 方向にミラーし歯を 1 個ずらしたもの。
function buildHalf(p, z, side, teeth) {
  const b = p.engage / 2;
  const plateEdge = -(b + 1.5);                    // 板の端（A 側）
  const stripY0 = plateEdge, stripY1 = -(b + 0.5); // 板の端に沿った補強リブ
  const big = p.width + p.height;
  const outline = T(new CrossSection([roundedRectPts(p.width, p.height, p.radius)]));

  const plate2d = T(outline.intersect(T(new CrossSection([rectPts(-big, -big, big, plateEdge)]))));
  const strip2d = T(outline.intersect(T(new CrossSection([rectPts(-big, stripY0, big, stripY1)]))));
  const parts = [T(plate2d.extrude(p.thickness)), T(strip2d.extrude(z.stripH))];

  // 同じ形の歯は 1 回だけ作って使い回す
  const cache = new Map();
  for (const t of teeth) {
    const key = `${t.len}|${t.ball}|${t.socket}`;
    if (!cache.has(key)) cache.set(key, makeTooth(p, z, t.len, t));
    parts.push(T(cache.get(key).translate([t.x, 0, 0])));
  }
  let half = T(Manifold.union(parts));
  if (side === 'B') half = T(half.mirror([0, 1, 0]));
  return half;
}

// Manifold -> { positions: Float32Array (xyz...), indices: Uint32Array }
function toMesh(m) {
  const mesh = m.getMesh();
  const n = mesh.numProp;
  let positions = mesh.vertProperties;
  if (n !== 3) {
    positions = new Float32Array(positions.length / n * 3);
    for (let i = 0, j = 0; i < mesh.vertProperties.length; i += n, j += 3) {
      positions[j] = mesh.vertProperties[i];
      positions[j + 1] = mesh.vertProperties[i + 1];
      positions[j + 2] = mesh.vertProperties[i + 2];
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(mesh.triVerts) };
}

// モデル全体を生成する。
//   opts.texts: 印字のリスト [{ polygons, target: 'A'|'B'|'both', label }]
//     polygons は text.js の textToPolygons の結果（表から見た座標）。
//     target のパーツの 1 層目（底面, Z = 0 〜 textDepth）に別パーツとして埋め込む。
//     底面は表から見ると左右が反転するので、ここで X を反転して配置する。
//     ジッパーなしのときは target に関係なく名刺全体に入れる。
// 返り値: {
//   parts:  [{ body: 'card'|'A'|'B', material: 'base'|'text', mesh: {positions, indices}, zippedY, printY }],
//   volume: mm³, textVolume: mm³,
//   textHits: [boolean]（opts.texts の各項目が実際にどこかのパーツに入ったか）,
//   teeth:  { total, A, B, endLen } | null,
//   warnings: [string],
// }
//   zippedY / printY は「閉じた状態」「印刷配置」でのパーツの Y 方向の移動量。
export function buildModel(params, { texts = [] } = {}) {
  if (!Manifold) throw new Error('initZipper() を先に await してください');
  const p = { ...DEFAULT_PARAMS, ...params };
  const warnings = [];
  try {
    let bodies, teethInfo = null;
    if (!p.zipOn) {
      const card = T(T(new CrossSection([roundedRectPts(p.width, p.height, p.radius)])).extrude(p.thickness));
      bodies = [{ body: 'card', solid: card, zippedY: 0, printY: 0 }];
    } else {
      const z = {
        h: Math.max(p.toothH, p.thickness),
        stripH: Math.min(Math.max(p.toothH, p.thickness), p.thickness + 0.4),
      };
      if (p.toothH < p.thickness) warnings.push('歯の高さを板の厚みに合わせました');
      const sockR = p.ballR + p.sockClr;
      if (sockR >= z.h / 2) warnings.push('ソケットが歯の高さに対して大きすぎます');
      if (sockR >= p.toothL - 0.3) warnings.push('ソケットが深く、歯の壁が薄くなっています');
      if (sockR >= p.engage / 2) warnings.push('ソケットがかみ合い幅からはみ出しています');
      if (p.ballP - p.toothGap > sockR) warnings.push('ボールがソケットより深く入りすぎます');

      const teeth = layoutTeeth(p);
      const tA = teeth.filter(t => t.owner === 'A');
      const tB = teeth.filter(t => t.owner === 'B');
      const A = buildHalf(p, z, 'A', tA);
      const B = buildHalf(p, z, 'B', tB);
      // 閉じた状態で A と B が干渉していないか確認
      const clash = T(A.intersect(B)).volume();
      if (clash > 1e-4) warnings.push(`閉じた状態で A と B が干渉しています（${clash.toFixed(3)} mm³）`);
      bodies = [
        { body: 'A', solid: A, zippedY: 0, printY: -p.printGap / 2 },
        { body: 'B', solid: B, zippedY: 0, printY: p.printGap / 2 },
      ];
      teethInfo = {
        total: teeth.length, A: tA.length, B: tB.length,
        endLen: teeth.length ? teeth[0].len : 0,   // 両端の歯の長さ
      };
    }

    // 印字: 各項目の文字の形を 1 層目の厚みで押し出す
    const depth = Math.min(p.textDepth, p.thickness);
    const items = texts.map(t => {
      if (!t.polygons || !t.polygons.length) return null;
      const mirrored = t.polygons.map(poly => poly.map(([x, y]) => [-x, y]));
      return { target: t.target || 'both', cs: T(new CrossSection(mirrored, 'EvenOdd')) };
    });
    if (items.some(Boolean) && p.textDepth > p.thickness) warnings.push('印字の厚みを板の厚みに合わせました');
    const hits = items.map(() => false);
    const goesTo = (it, body) => body === 'card' || it.target === 'both' || it.target === body;

    // 各パーツを「文字部分」と「残り」に分ける
    const parts = [];
    let volume = 0, textVolume = 0;
    for (const b of bodies) {
      volume += b.solid.volume();
      let base = b.solid;
      const mine = items.map((it, i) => it && goesTo(it, b.body) ? i : -1).filter(i => i >= 0);
      if (mine.length) {
        // どの項目がこのパーツに実際に掛かっているか（範囲外の警告用）
        for (const i of mine) {
          if (!hits[i] && !T(b.solid.intersect(T(items[i].cs.extrude(depth)))).isEmpty()) hits[i] = true;
        }
        const cs = mine.length === 1 ? items[mine[0]].cs : T(CrossSection.union(mine.map(i => items[i].cs)));
        const textSolid = T(cs.extrude(depth));
        const txt = T(b.solid.intersect(textSolid));
        if (!txt.isEmpty()) {
          base = T(b.solid.subtract(textSolid));
          textVolume += txt.volume();
          parts.push({ body: b.body, material: 'text', mesh: toMesh(txt), zippedY: b.zippedY, printY: b.printY });
        }
      }
      parts.push({ body: b.body, material: 'base', mesh: toMesh(base), zippedY: b.zippedY, printY: b.printY });
    }
    texts.forEach((t, i) => {
      if (items[i] && !hits[i]) warnings.push(`「${t.label ?? i + 1}」が印字するパーツの範囲外です（位置 Y を確認）`);
    });

    return { parts, volume, textVolume, textHits: hits, teeth: teethInfo, warnings };
  } finally {
    emptyTrash();
  }
}
