// ===============================================================
// 2 色 3MF の書き出し
//   パーツ（A, B など）ごとに 1 つのオブジェクトを作り、その中に
//   「ベース（色 1）」と「文字（色 2）」を別パーツ（component）として入れる。
//   - 3MF 標準の basematerials で表示色を付ける
//   - Bambu Studio / Orca Slicer 向けに Metadata/model_settings.config で
//     パーツごとのフィラメント番号（ベース = 1, 文字 = 2）も指定する
// ===============================================================
import { zipSync, strToU8 } from 'fflate';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = c => (c.startsWith('#') ? c : '#' + c).toUpperCase().slice(0, 7) + 'FF';
const num = v => (Math.round(v * 1e4) / 1e4).toString();

// parts: [{ body, material: 'base'|'text', mesh: {positions, indices}, offsetY }]
export function make3MF(parts, { baseColor = '#FFFFFF', textColor = '#000000', title = 'namecard' } = {}) {
  const MAT = { base: 0, text: 1 };
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `<metadata name="Title">${esc(title)}</metadata>`,
    '<resources>',
    '<basematerials id="1">',
    `<base name="base" displaycolor="${hex(baseColor)}"/>`,
    `<base name="text" displaycolor="${hex(textColor)}"/>`,
    '</basematerials>');

  let nextId = 2;
  const groups = new Map(); // body -> [{ id, material, name }]
  for (const part of parts) {
    const id = nextId++;
    const name = `${part.body}_${part.material}`;
    const { positions: P, indices: I } = part.mesh;
    const dy = part.offsetY || 0;
    out.push(`<object id="${id}" type="model" name="${esc(name)}" pid="1" pindex="${MAT[part.material]}"><mesh><vertices>`);
    const vs = [];
    for (let i = 0; i < P.length; i += 3) vs.push(`<vertex x="${num(P[i])}" y="${num(P[i + 1] + dy)}" z="${num(P[i + 2])}"/>`);
    out.push(vs.join(''), '</vertices><triangles>');
    const ts = [];
    for (let i = 0; i < I.length; i += 3) ts.push(`<triangle v1="${I[i]}" v2="${I[i + 1]}" v3="${I[i + 2]}"/>`);
    out.push(ts.join(''), '</triangles></mesh></object>');
    if (!groups.has(part.body)) groups.set(part.body, []);
    groups.get(part.body).push({ id, material: part.material, name });
  }

  const items = [];
  for (const [body, comps] of groups) {
    const id = nextId++;
    out.push(`<object id="${id}" type="model" name="${esc(body)}"><components>`,
      ...comps.map(c => `<component objectid="${c.id}"/>`), '</components></object>');
    items.push({ id, body, comps });
  }
  out.push('</resources><build>', ...items.map(it => `<item objectid="${it.id}"/>`), '</build></model>');

  // Bambu Studio / Orca 用: パーツごとのフィラメント番号
  const cfg = ['<?xml version="1.0" encoding="UTF-8"?>', '<config>'];
  for (const it of items) {
    cfg.push(`  <object id="${it.id}">`, `    <metadata key="name" value="${esc(it.body)}"/>`,
      '    <metadata key="extruder" value="1"/>');
    for (const c of it.comps) {
      cfg.push(`    <part id="${c.id}" subtype="normal_part">`,
        `      <metadata key="name" value="${esc(c.name)}"/>`,
        `      <metadata key="extruder" value="${c.material === 'text' ? 2 : 1}"/>`,
        '    </part>');
    }
    cfg.push('  </object>');
  }
  cfg.push('</config>');

  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
      '<Default Extension="config" ContentType="text/xml"/>' +
      '</Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
      '</Relationships>'),
    '3D/3dmodel.model': strToU8(out.join('\n')),
    'Metadata/model_settings.config': strToU8(cfg.join('\n')),
  });
}
