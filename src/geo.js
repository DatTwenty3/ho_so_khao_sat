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

/* "hố khoan mố M1 (Cầu số 2)" -> { key: 'M1-CS2', label: 'mố M1 (Cầu số 2)', bridge: 'Cầu số 2' } */
function holeOf(text) {
  const m = /hố khoan\s+(mố|trụ)?\s*([A-ZĐ]+\d+)\s*\(\s*cầu\s*số\s*(\d+)\s*\)/i.exec(nfc(text));
  if (!m) return null;
  const code = m[2].toUpperCase(), bridge = `Cầu số ${m[3]}`;
  return { key: `${code}-CS${m[3]}`, label: `${m[1] ? m[1].toLowerCase() + ' ' : ''}${code} (${bridge})`, bridge };
}

/* ---------- Khối lượng ---------- */
const METRICS = [
  { key: 'meters', test: /mét khoan/i, unit: 'm' },
  { key: 'samples', test: /mẫu/i, unit: 'mẫu' },
  { key: 'vst', test: /VST/i, unit: 'lần' },
  { key: 'spt', test: /SPT/i, unit: 'lần' },
];

/* Cột khối lượng địa chất: mỗi dòng "Chỉ tiêu: số đơn vị", chung cho cả ngày. */
function geoQty(row) {
  return lines(row.qty).map(line => {
    const m = /^(.*?)\s*:\s*([\d.,]+)\s*(.*)$/.exec(line);
    if (!m) return { name: line, unit: '', qty: '', key: null };
    const metric = METRICS.find(x => x.test.test(nfc(m[1])));
    return { name: m[1], unit: m[3].trim() || metric?.unit || '', qty: m[2], key: metric?.key || null };
  });
}

/* Nhật ký: các dòng công việc, rồi mỗi chỉ tiêu khối lượng thành một dòng riêng. */
const geoDayItems = row => [
  ...lines(row.content).map(name => ({ name, unit: '', qty: '' })),
  ...geoQty(row).map(({ name, unit, qty }) => ({ name, unit, qty })),
];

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
    const hole = holeOf(line);
    if (hole) found.set(hole.key, hole);
  }
  return [...found.values()];
}

function geoRowWarning(row) {
  const qty = geoQty(row);
  if (!qty.length) return '';
  if (qty.some(q => !q.key || parseNum(q.qty) === null)) return 'Có dòng khối lượng không nhận ra';
  const n = drilled(row).length;
  return n === 1 ? '' : n ? 'Khoan nhiều hố trong một ngày' : 'Không rõ khối lượng của hố nào';
}

/* Cộng khối lượng khoan của một hố (hole = null: mọi hố) từ đầu lịch đến dòng upto. */
function holeTotals(schedule, key, upto) {
  const sum = { meters: 0, samples: 0, vst: 0, spt: 0 }, doubtful = [];
  for (let i = 0; i <= upto; i++) {
    const holes = drilled(schedule[i]);
    if (key && !holes.some(h => h.key === key)) continue;
    if (geoRowWarning(schedule[i])) doubtful.push(i + 1);
    if (key && holes.length !== 1) continue;      // không chia được khối lượng cho từng hố
    for (const q of geoQty(schedule[i])) {
      const n = parseNum(q.qty);
      if (q.key && n !== null) sum[q.key] = Math.round((sum[q.key] + n) * 1e4) / 1e4;
    }
  }
  return { sum, doubtful };
}

/* ---------- Bảng lấp hố khoan (sheet "Bảng M1-CS2") ---------- */
const fmtDepth = n => (Math.abs(n * 10 - Math.round(n * 10)) < 1e-9 ? n.toFixed(1) : n.toFixed(2)).replace('.', ',');

function parseHoleSheet(rows) {
  const norm = v => nfc(v).trim().toUpperCase();
  const hi = rows.findIndex(r => Object.values(r).some(v => norm(v) === 'LẦN THỨ'));
  if (hi < 0) return null;
  const col = prefix => Object.keys(rows[hi]).find(k => norm(rows[hi][k]).startsWith(prefix));
  const c = { no: col('LẦN'), from: col('ĐỘ SÂU'), layer: col('ĐỊA TẦNG'), material: col('VẬT LIỆU'), thick: col('BỀ DÀY'), note: col('GHI CHÚ') };
  if (!c.from) return null;
  c.to = String.fromCharCode(c.from.charCodeAt(0) + 1);
  const layers = [];
  const text = v => String(v ?? '').trim();
  for (const r of rows.slice(hi + 1)) {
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
    // Mẫu nguyên dạng = số lần VST, không nguyên dạng = số lần SPT (người dùng chốt, sửa tay được).
    if (sum.vst + sum.spt !== sum.samples)
      warnings.push(`Số mẫu (${sum.samples}) khác VST + SPT (${sum.vst} + ${sum.spt}) — kiểm tra cột mẫu nguyên dạng / không nguyên dạng.`);
    return { ...base, samples: [{ hole: cap(hole.label), nd: String(sum.vst), knd: String(sum.spt), total: String(sum.samples) }] };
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
    if (from !== null && to !== null && thick !== null && Math.abs(to - from - thick) > 0.001)
      warnings.push(`Bảng ${hole.key}: lớp từ ${l.from} đến ${l.to} ghi bề dày ${l.thick}, tính ra ${fmtDepth(to - from)}.`);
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
