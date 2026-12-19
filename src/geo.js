/* Khảo sát địa chất: suy ra biên bản theo hố khoan từ lịch và bảng lấp hố khoan, rồi thế vào mẫu.
   Một ngày nghiệm thu hố khoan tách thành 3 biên bản: lấy mẫu (LMVL), thành phần công tác (NTTP),
   lấp lỗ khoan (NTLLK). Ngày nghiệm thu khác dùng biên bản chung (NT) theo bố cục địa hình. */
'use strict';

const GEO_TYPES = {
  LMVL: { name: 'Lấy mẫu', folder: 'Biên bản lấy mẫu' },
  NTTP: { name: 'Thành phần công tác', folder: 'Biên bản thành phần công tác' },
  NTLLK: { name: 'Lấp lỗ khoan', folder: 'Biên bản lấp lỗ khoan' },
  NT: { name: 'Nghiệm thu', folder: 'Biên bản nghiệm thu' },
};

const nfc = s => String(s ?? '').normalize('NFC');

/* "hố khoan mố M1 (Cầu số 2)" -> [{ key: 'M1-CS2', label: 'mố M1 (Cầu số 2)', bridge: 'Cầu số 2' }].
   Một câu có thể ghi nhiều hố: "hố khoan mố M2 (Cầu số 1), M1 (Cầu số 2)". Hố không ghi mố/trụ thì
   suy theo mã (M: mố, T: trụ). */
function holesOf(text) {
  const s = nfc(text), at = s.search(/hố khoan/i);
  if (at < 0) return [];
  const found = [], re = /(mố|trụ)?\s*\b([A-ZĐ]+\d+)\s*\(\s*cầu\s*số\s*(\d+)\s*\)/gi;
  for (const m of s.slice(at).matchAll(re)) {
    const code = m[2].toUpperCase(), bridge = `Cầu số ${m[3]}`;
    const kind = m[1] ? m[1].toLowerCase() : code[0] === 'M' ? 'mố' : code[0] === 'T' ? 'trụ' : '';
    found.push({ key: `${code}-CS${m[3]}`, label: `${kind ? kind + ' ' : ''}${code} (${bridge})`, bridge });
  }
  return found;
}
const holeOf = text => holesOf(text)[0] || null;

/* ---------- Khối lượng ---------- */
const METRICS = [
  { key: 'meters', test: /mét khoan/i, unit: 'm' },
  { key: 'samples', test: /mẫu/i, unit: 'mẫu' },
  { key: 'vst', test: /VST/i, unit: 'lần' },
  { key: 'spt', test: /SPT/i, unit: 'lần' },
];

/* Cột khối lượng địa chất: mỗi dòng "Chỉ tiêu: số đơn vị". Ngày khoan nhiều hố thì chia nhóm bằng dòng
   "* Cầu số n": các chỉ tiêu bên dưới thuộc nhóm đó (bridge). Không có nhóm thì chung cho cả ngày.
   Số mẫu có thể kèm "(12 nguyên dạng, 3 không nguyên dạng)": tách ra nd/knd. */
const BRIDGE_HEAD = /^\*?\s*cầu\s*số\s*(\d+)\s*:?\s*$/i;
function geoQty(row) {
  let bridge = null;
  const out = [];
  for (const line of lines(row.qty)) {
    const head = BRIDGE_HEAD.exec(nfc(line).replace(/^\*\s*/, '* '));
    if (head) { bridge = `Cầu số ${head[1]}`; out.push({ head: true, bridge, name: line, unit: '', qty: '', key: null }); continue; }
    const m = /^(.*?)\s*:\s*([\d.,]+)\s*(.*)$/.exec(line);
    if (!m) { out.push({ name: line, unit: '', qty: '', key: null, bridge }); continue; }
    const metric = METRICS.find(x => x.test.test(nfc(m[1])));
    let unit = m[3].trim(), note = '';
    const paren = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(unit);
    if (paren) { unit = paren[1].trim(); note = paren[2].trim(); }
    const item = { name: m[1], unit: unit || metric?.unit || '', qty: m[2], key: metric?.key || null, bridge, note };
    if (metric?.key === 'samples') {
      const text = nfc(note || unit);
      const knd = /(\d+)\s*(?:mẫu\s*)?không\s+nguyên\s+dạng/i.exec(text);
      const nd = /(\d+)\s*(?:mẫu\s*)?nguyên\s+dạng/i.exec(text.replace(/\d+\s*(?:mẫu\s*)?không\s+nguyên\s+dạng/gi, ''));
      if (nd || knd) { item.nd = nd ? +nd[1] : 0; item.knd = knd ? +knd[1] : 0; }
      else if (/nguyên\s+dạng/i.test(text)) {           // "10 mẫu nguyên dạng": cả số mẫu cùng một loại
        const n = parseNum(m[2]), not = /không\s+nguyên\s+dạng/i.test(text);
        if (n !== null) { item.nd = not ? 0 : n; item.knd = not ? n : 0; }
      }
      if (/nguyên\s+dạng/i.test(nfc(unit))) item.unit = metric.unit;   // "10 mẫu nguyên dạng": đơn vị là mẫu
    }
    out.push(item);
  }
  return out;
}

/* Hố nhận khối lượng của một dòng chỉ tiêu: theo nhóm "Cầu số n", hoặc hố duy nhất khoan trong ngày. */
function qtyHole(q, holes) {
  const list = q.bridge ? holes.filter(h => h.bridge === q.bridge) : holes;
  return list.length === 1 ? list[0] : null;
}

/* Nhật ký: các dòng công việc, rồi mỗi chỉ tiêu khối lượng thành một dòng riêng.
   Dòng nhóm "* Cầu số n" ghi rõ hố khoan của nhóm. */
function geoDayItems(row) {
  const holes = drilled(row);
  return [
    ...lines(row.content).map(name => ({ name, unit: '', qty: '' })),
    ...geoQty(row).map(q => {
      if (q.head) {
        const hole = qtyHole(q, holes);
        return { name: hole ? `Hố khoan ${hole.label}:` : `${q.bridge}:`, unit: '', qty: '' };
      }
      return { name: q.note ? `${q.name} (${q.note})` : q.name, unit: q.unit, qty: q.qty };
    }),
  ];
}

/* Nhật ký ngày khoan dài quá một trang: từ mục III đến chữ ký đi liền nhau, không bỏ tiêu đề ở cuối trang. */
function fillGeoDiaryXml(doc, row) {
  fillDiaryXml(doc, row, geoDayItems(row));
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const nodes = [...body.children];
  const from = nodes.findIndex(n => n.localName === 'p' && /CÁC VẤN ĐỀ/i.test(textOf(n)));
  const sign = nodes.indexOf(kids(body, 'tbl').pop());
  if (from < 0 || sign < from) return;
  for (const node of nodes.slice(from, sign + 1)) {
    if (node.localName === 'p') keepNext(node);
    if (node.localName !== 'tbl') continue;
    kids(node, 'tr').forEach(tr => setFlag(tr, 'trPr', 'cantSplit'));
    if (node !== nodes[sign]) [...node.getElementsByTagNameNS(W, 'p')].forEach(keepNext);
  }
}
fillGeoDiaryXml.kind = 'nk';

/* Các hố được khoan trong ngày (không tính dòng nghiệm thu). */
function drilled(row) {
  const found = new Map();
  for (const line of lines(row.content)) {
    if (isAccept(line) || !/khoan khảo sát hố khoan/i.test(nfc(line))) continue;
    for (const hole of holesOf(line)) found.set(hole.key, hole);
  }
  return [...found.values()];
}

function geoRowWarning(row) {
  const qty = geoQty(row).filter(q => !q.head);
  if (!qty.length) return '';
  if (qty.some(q => !q.key || parseNum(q.qty) === null)) return 'Có dòng khối lượng không nhận ra';
  const holes = drilled(row);
  if (!holes.length) return 'Không rõ khối lượng của hố nào';
  const lost = qty.filter(q => !qtyHole(q, holes));
  if (!lost.length) return '';
  const bridges = [...new Set(lost.map(q => q.bridge).filter(Boolean))];
  return bridges.length ? `Không rõ khối lượng ${bridges.join(', ')} của hố nào`
    : 'Khoan nhiều hố trong một ngày — chia khối lượng bằng dòng "* Cầu số n"';
}

/* Cộng khối lượng khoan của một hố (hole = null: mọi hố) từ đầu lịch đến dòng upto. */
/* sum.nd/knd: số mẫu nguyên dạng / không nguyên dạng ghi trong Excel; split = mọi dòng mẫu đều ghi rõ. */
function holeTotals(schedule, key, upto) {
  const sum = { meters: 0, samples: 0, vst: 0, spt: 0, nd: 0, knd: 0 }, doubtful = [];
  let split = true, any = false;
  for (let i = 0; i <= upto; i++) {
    const holes = drilled(schedule[i]);
    if (key && !holes.some(h => h.key === key)) continue;
    if (geoRowWarning(schedule[i])) doubtful.push(i + 1);
    for (const q of geoQty(schedule[i])) {
      const n = parseNum(q.qty);
      if (!q.key || n === null) continue;
      if (key && qtyHole(q, holes)?.key !== key) continue;   // khối lượng của hố khác, hoặc không chia được
      sum[q.key] = Math.round((sum[q.key] + n) * 1e4) / 1e4;
      if (q.key !== 'samples') continue;
      any = true;
      if (q.nd === undefined || q.nd + q.knd !== n) split = false;
      else { sum.nd += q.nd; sum.knd += q.knd; }
    }
  }
  return { sum, doubtful, split: any && split };
}

/* ---------- Bảng lấp hố khoan (sheet "Bảng M1-CS2") ---------- */
const fmtDepth = n => (Math.abs(n * 10 - Math.round(n * 10)) < 1e-9 ? n.toFixed(1) : n.toFixed(2)).replace('.', ',');

function parseHoleSheet(rows) {
  const norm = v => nfc(v).trim().toUpperCase();
  const hi = rows.findIndex(r => Object.values(r).some(v => norm(v) === 'LẦN THỨ'));
  if (hi < 0) return null;
  const col = prefix => Object.keys(rows[hi]).find(k => norm(rows[hi][k]).startsWith(prefix));
  // "Địa tầng (lớp)" hoặc "Tên địa tầng (lớp)".
  const layerCol = Object.keys(rows[hi]).find(k => norm(rows[hi][k]).includes('ĐỊA TẦNG'));
  const c = { no: col('LẦN'), from: col('ĐỘ SÂU'), layer: layerCol, material: col('VẬT LIỆU'), thick: col('BỀ DÀY'), note: col('GHI CHÚ') };
  if (!c.from) return null;
  c.to = String.fromCharCode(c.from.charCodeAt(0) + 1);
  const layers = [];
  const text = v => String(v ?? '').trim();
  // Độ sâu ghi dạng chữ ("64.0") cũng nhận như số.
  const num = v => typeof v === 'number' ? v : /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(String(v ?? '')) ? parseFloat(String(v).replace(',', '.')) : null;
  for (const r0 of rows.slice(hi + 1)) {
    const r = { ...r0 };
    for (const k of [c.from, c.to, c.thick]) if (k && num(r[k]) !== null) r[k] = num(r[k]);
    // Một lớp bắt đầu ở dòng có đủ "Từ" và "Đến"; các dòng ngay dưới là phần nối của lớp đó.
    if (typeof r[c.from] === 'number' && typeof r[c.to] === 'number')
      layers.push({ no: [], from: r[c.from], to: r[c.to], layer: [], material: [], thick: r[c.thick], note: [] });
    const last = layers[layers.length - 1];
    if (!last) continue;
    for (const k of ['no', 'layer', 'material', 'note']) if (text(r[c[k]])) last[k].push(text(r[c[k]]));
  }
  return layers.map(l => ({
    no: l.no.join('\n'), from: fmtDepth(l.from), to: fmtDepth(l.to), layer: l.layer.join(' '),
    material: l.material.join('\n'), thick: typeof l.thick === 'number' ? fmtDepth(l.thick) : text(l.thick), note: l.note.join(' '),
  }));
}

function holeSheets(sheets) {
  const holes = {};
  for (const { name, rows } of sheets.slice(1)) {
    const m = /^bảng\s+([A-ZĐ]+\d+)\s*-\s*CS\s*(\d+)/i.exec(nfc(name).trim());
    const layers = m && parseHoleSheet(rows);
    if (layers) holes[`${m[1].toUpperCase()}-CS${m[2]}`] = layers;
  }
  return holes;
}

/* ---------- Danh sách biên bản ---------- */
function geoType(line) {
  if (!holeOf(line)) return 'NT';
  const s = nfc(line);
  return /lấp/i.test(s) ? 'NTLLK' : /chiều dài khoan/i.test(s) ? 'NTTP' : /mẫu/i.test(s) ? 'LMVL' : 'NT';
}

/* Mỗi biên bản: { key, i (dòng lịch), type, hole, line, number }. Số đánh riêng theo từng loại. */
function geoRefs(schedule) {
  const refs = [], count = {};
  schedule.forEach((row, i) => {
    if (!row.nt || !row.date) return;
    const accepted = lines(row.content).filter(isAccept);
    const own = new Map();
    for (const line of accepted) {
      const type = geoType(line), hole = holeOf(line);
      if (type !== 'NT') own.set(`${row.id}|${type}|${hole.key}`, { type, hole, line });
    }
    const list = [...own].map(([key, ref]) => ({ key, i, ...ref }));
    if (!list.length || accepted.some(l => geoType(l) === 'NT')) list.push({ key: `${row.id}|NT`, i, type: 'NT' });
    for (const ref of list) {
      count[ref.type] = (count[ref.type] || 0) + 1;
      refs.push({ ...ref, number: String(count[ref.type]).padStart(2, '0') });
    }
  });
  return refs;
}

const geoSubject = line => cap(nfc(line).replace(/^nghiệm thu\s+/i, '').replace(/\s*:\s*["“][^"”]*["”]\s*\.?\s*$/, '').replace(/[.;]+$/, '').trim());

function drillItems(sum, depthName) {
  const items = [
    { name: depthName, unit: 'Mét', qty: fmtDepth(sum.meters) },
    { name: 'Số mẫu đất lấy ngoài hiện trường', unit: 'Mẫu', qty: String(sum.samples) },
    { name: 'Thí nghiệm xuyên tiêu chuẩn SPT. Cấp đất đá cấp I-III', unit: 'Lần', qty: String(sum.spt) },
  ];
  if (sum.vst) items.push({ name: 'Thí nghiệm cắt cánh VST', unit: 'Lần', qty: String(sum.vst) });
  return items;
}

/* Nội dung đề xuất cho một biên bản. data = { schedule, holes }. */
function geoSuggest(data, ref) {
  const { schedule, holes = {} } = data;
  const row = schedule[ref.i], warnings = [];
  const head = { number: ref.number, numberEdited: false, date: row.date, start: row.date, end: row.date, warnings };

  if (ref.type === 'NT') {
    const accepted = lines(row.content).filter(l => isAccept(l) && geoType(l) === 'NT');
    const checks = lines(row.content).filter(l => /^kiểm tra/i.test(nfc(l)));
    const source = accepted.length ? accepted : checks.length ? checks : lines(row.content);
    const subjects = source.map(l => cap(baseName(l.replace(/\s*\(biên bản\)/i, ''))));
    let items = subjects.map(name => ({ name, unit: '', qty: '' }));
    if (accepted.some(l => /hoàn thành/i.test(nfc(l)))) {
      const { sum, doubtful } = holeTotals(schedule, null, ref.i);
      items = drillItems(sum, 'Khoan xoay bơm rửa để lấy mẫu ở trên cạn. Cấp đất đá I-III');
      if (doubtful.length) warnings.push(`Khối lượng ở dòng ${doubtful.join(', ')} của lịch cần xem lại.`);
    }
    if (subjects.some(s => /địa hình/i.test(s))) warnings.push('Hồ sơ địa chất nhưng nội dung lịch ghi "địa hình" — kiểm tra lại trong Excel.');
    return { ...head, subjects: subjects.join('\n'), group: 'Khảo sát địa chất', items, conclusions: subjects.join('\n') };
  }

  const { hole } = ref;
  const base = { ...head, subjects: geoSubject(ref.line) };
  const { sum, doubtful } = holeTotals(schedule, hole.key, ref.i);
  if (doubtful.length) warnings.push(`Khối lượng ở dòng ${doubtful.join(', ')} của lịch cần xem lại.`);
  if (!sum.meters) warnings.push(`Không tìm thấy khối lượng khoan của hố ${hole.label} trong lịch.`);

  if (ref.type === 'LMVL') {
    // Excel ghi rõ "(12 nguyên dạng, 3 không nguyên dạng)" ở mọi dòng mẫu của hố thì lấy theo đó.
    // Không thì: nguyên dạng = số lần VST, không nguyên dạng = số lần SPT (người dùng chốt, sửa tay được).
    const { split } = holeTotals(schedule, hole.key, ref.i);
    let nd = sum.vst, knd = sum.spt;
    if (split) { nd = sum.nd; knd = sum.knd; }
    else if (sum.vst + sum.spt !== sum.samples)
      warnings.push(`Số mẫu (${sum.samples}) khác VST + SPT (${sum.vst} + ${sum.spt}) — kiểm tra cột mẫu nguyên dạng / không nguyên dạng.`);
    if (!split && sum.nd + sum.knd > 0)
      warnings.push(`Có dòng mẫu của hố ${hole.label} không ghi rõ nguyên dạng / không nguyên dạng: đang tính nguyên dạng = VST, không nguyên dạng = SPT.`);
    return { ...base, samples: [{ hole: cap(hole.label), nd: String(nd), knd: String(knd), total: String(sum.samples) }] };
  }
  if (ref.type === 'NTTP') {
    const depth = `Khoan xoay bơm rửa để lấy mẫu ở trên cạn. Độ sâu hố khoan từ 0,0m đến ${fmtDepth(sum.meters)}m. Cấp đất đá I-III`;
    return {
      ...base, hangMuc: hole.bridge, group: `Khảo sát địa chất hố khoan ${hole.label}`,
      items: drillItems(sum, depth), conclusions: `Khảo sát địa chất hố khoan ${hole.label}`,
    };
  }
  const layers = structuredClone(holes[hole.key] || []);
  if (!layers.length) warnings.push(`Không có sheet "Bảng ${hole.key}" trong Excel — nhập bảng lấp bằng tay.`);
  for (const l of layers) {
    const from = parseNum(l.from), to = parseNum(l.to), thick = parseNum(l.thick);
    if (from !== null && to !== null && thick !== null && Math.abs(Math.abs(to - from) - thick) > 0.001)
      warnings.push(`Bảng ${hole.key}: lớp từ ${l.from} đến ${l.to} ghi bề dày ${l.thick}, tính ra ${fmtDepth(Math.abs(to - from))}.`);
  }
  const top = layers.length ? parseNum(layers[0].from) : null;
  if (top !== null && sum.meters && Math.abs(Math.abs(top) - sum.meters) > 0.001)
    warnings.push(`Bảng lấp bắt đầu ở ${layers[0].from} m nhưng tổng mét khoan là ${fmtDepth(sum.meters)} m.`);
  return { ...base, hangMuc: hole.bridge, holeLabel: hole.label, time: '', fillDate: row.date, layers };
}

/* ---------- Thế vào mẫu ---------- */
const isPageBreak = el => [...el.getElementsByTagNameNS(W, 'br')].some(b => b.getAttributeNS(W, 'type') === 'page');

/* File mẫu địa chất chứa nhiều biên bản cách nhau bằng ngắt trang: chỉ giữ biên bản có số /<đuôi>. */
function keepBlock(doc, suffix) {
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const blocks = [[]], breaks = [];
  for (const node of [...body.children]) {
    if (node.localName === 'sectPr') continue;
    if (node.localName === 'p' && isPageBreak(node)) { breaks.push(node); blocks.push([]); continue; }
    blocks[blocks.length - 1].push(node);
  }
  const re = new RegExp('/\\s*' + suffix + '(?![A-Z])');
  const keep = need(blocks.find(b => b.some(node => re.test(textOf(node)))), 'biên bản số …/' + suffix);
  [...breaks, ...blocks.filter(b => b !== keep).flat()].forEach(node => body.removeChild(node));
  return body;
}

/* Phần giống nhau của 3 biên bản hố khoan: ngày, số, đối tượng, thời gian, hạng mục. */
function fillGeoHead(doc, rec, suffix) {
  const body = keepBlock(doc, suffix);
  const ps = kids(body, 'p');
  const dateP = need(ps.find(p => hlRuns(p).length), 'ngày lập biên bản');
  const head = need(ps.find(p => textOf(p).includes('Đối tượng kiểm tra')), 'Đối tượng kiểm tra');
  const subjects = [];
  for (let n = head.nextElementSibling; n && n.localName === 'p' && hlRuns(n).length; n = n.nextElementSibling) subjects.push(n);
  const start = need(ps.find(p => textOf(p).includes('Bắt đầu') && hlRuns(p).length), 'Bắt đầu');
  const end = need(ps.find(p => textOf(p).includes('Kết thúc') && hlRuns(p).length), 'Kết thúc');
  const num = ps.find(p => textOf(p).includes('BIÊN BẢN SỐ'));
  const item = ps.find(p => textOf(p).includes('Hạng mục:') && hlRuns(p).length);

  for (const [p, iso] of [[dateP, rec.date], [start, rec.start], [end, rec.end]]) {
    fillPara(p, longDate(iso));
    fixYear(p, iso);
  }
  if (num && rec.number) replaceAcross(tNodes(num), new RegExp('(\\d+)\\s*\\/\\s*' + suffix), rec.number.trim());
  if (item) fillPara(item, rec.hangMuc);
  fillBlock(need(subjects, 'dòng đối tượng kiểm tra'), lines(rec.subjects).map(s => '- ' + s));
  return body;
}

const findTable = (body, ...words) => need(kids(body, 'tbl').find(t => words.every(w => textOf(t).includes(w))), 'bảng "' + words[0] + '"');

function fillSampleXml(doc, rec) {
  const body = fillGeoHead(doc, rec, 'LMVL');
  const table = findTable(body, 'Hố khoan', 'Tổng số mẫu');
  const data = need(kids(table, 'tr').slice(2), 'dòng mẫu của bảng lấy mẫu');
  fillRows(table, data[0], data, rec.samples.map((s, i) => [String(i + 1), s.hole, s.nd, s.knd, s.total]));
  keepSignature(body, table);
}

function fillWorkXml(doc, rec) {
  const body = fillGeoHead(doc, rec, 'NTTP');
  const table = findTable(body, 'Hạng mục công việc');
  const order = [...body.children];
  const concl = kids(body, 'p').filter(p => order.indexOf(p) > order.indexOf(table) && hlRuns(p).length);
  fillBlock(need(concl, 'phần kết luận'), lines(rec.conclusions).map(s => '+ ' + s.replace(/[.;]+$/, '') + '.'));
  const trs = kids(table, 'tr');
  const group = need(trs[1], 'dòng nhóm'), proto = need(trs[2], 'dòng công việc').cloneNode(true);
  kids(group, 'tc').forEach((tc, i) => { if (i === 1) fillCell(tc, rec.group); });
  if (!rec.group.trim()) table.removeChild(group);
  fillRows(table, proto, trs.slice(2), rec.items.map((it, i) => [String(i + 1), it.name, it.unit, it.qty]));
  keepSignature(body, table);
}

function fillBackfillXml(doc, rec) {
  const body = fillGeoHead(doc, rec, 'NTLLK');
  const done = need(kids(body, 'p').find(p => textOf(p).includes('Khối lượng thực hiện') && hlRuns(p).length), 'thời điểm lấp hố khoan');
  fillPara(done, `${rec.holeLabel} vào lúc ${rec.time.trim() || '…… giờ …… phút'}: Ngày ${dmy(rec.fillDate || rec.date)}`);
  const concl = need(kids(body, 'p').find(p => textOf(p).includes('Chấp nhận nghiệm thu') && hlRuns(p).length), 'phần kết luận');
  fillPara(concl, rec.holeLabel);

  const table = findTable(body, 'Vật liệu lấp');
  const data = need(kids(table, 'tr').slice(2), 'dòng mẫu của bảng lấp');
  const proto = data[0].cloneNode(true);
  // Mẫu gộp dọc cột "Lần thứ" cho cả bảng: tách ra để mỗi lớp ghi số của mình.
  const merge = kid(kid(kids(proto, 'tc')[0], 'tcPr'), 'vMerge');
  if (merge) merge.parentNode.removeChild(merge);
  fillRows(table, proto, data, rec.layers.map(l => [l.no, l.from, l.to, l.layer, l.material, l.thick, l.note]));
  keepSignature(body, table);
}

/* Biên bản chung theo bố cục địa hình, đổi phần chữ riêng của địa chất. Người ký, công ty do applyInfo thế. */
function fillGeoNtXml(doc, rec) {
  fillRecordXml(doc, rec);
  for (const p of kids(doc.getElementsByTagNameNS(W, 'body')[0], 'p'))
    replaceAcross(tNodes(p), /Nhật ký khảo sát (địa hình)/, 'địa chất');
}

const GEO_FILL = { LMVL: fillSampleXml, NTTP: fillWorkXml, NTLLK: fillBackfillXml, NT: fillGeoNtXml };
