/* Khảo sát địa chất: suy ra biên bản theo hố khoan từ lịch và bảng lấp hố khoan, rồi thế vào mẫu.
   Một ngày nghiệm thu hố khoan tách thành 3 biên bản: lấy mẫu (LMVL), thành phần công tác (NTTP),
   lấp lỗ khoan (NTLLK). Biên bản chung (NT) có 7 loại, xem geo-nt.js; dòng nghiệm thu không nhận ra loại
   thì dùng bố cục địa hình. */
'use strict';

const GEO_TYPES = {
  LMVL: { name: 'Lấy mẫu', folder: 'Biên bản lấy mẫu' },
  NTTP: { name: 'Thành phần công tác', folder: 'Biên bản thành phần công tác' },
  NTLLK: { name: 'Lấp lỗ khoan', folder: 'Biên bản lấp lỗ khoan' },
  NT: { name: 'Nghiệm thu', folder: 'Biên bản nghiệm thu' },
};

const nfc = s => String(s ?? '').normalize('NFC');

/* Chữ viết tắt, gõ sai được viết đủ trong hồ sơ xuất. Chỉ đụng tới chữ, không đụng số liệu; lịch và Excel giữ nguyên. */
const PLAIN_WORDS = [
  [/½\s*cứng/gi, 'nửa cứng'], [/(?<!\p{L})kc\s*chặ[ct](?!\p{L})/giu, 'kết cấu chặt'], [/bentonic(?!\p{L})/giu, 'Bentonite'],
  [/thí nghiêm/g, 'thí nghiệm'], [/phòng TN(?!\p{L})/gu, 'phòng thí nghiệm'],
];
const plainText = s => PLAIN_WORDS.reduce((out, [re, to]) => out.replace(re, to), nfc(s));
function plainWordNotes(schedule, holes) {
  const all = nfc([...schedule.map(r => r.content), ...Object.values(holes).flat().flatMap(l => [l.layer, l.material])].join('\n'));
  return PLAIN_WORDS.map(([re, to]) => { const hit = all.match(re); return hit && `"${hit[0]}" → "${to}" (${hit.length} chỗ)`; }).filter(Boolean);
}

/* Đội khoan phụ trách một cầu, theo sheet "Nhân sự". */
const teamOf = (teams, bridge) => (teams || []).find(t => bridgeNums(t.bridges).includes(bridgeNums(bridge)[0]));

/* Vị trí của dòng lịch trong Excel, để cảnh báo chỉ đúng ô. Dòng thêm trên web không có vị trí. */
const ddmm = iso => iso ? dmy(iso).slice(0, 5) : 'chưa có ngày';
const cellOf = (row, col) => row.src?.row && row.src[col] ? row.src[col] + row.src.row : '';
const rowPlace = row => `ngày ${ddmm(row.date)}${row.src?.row ? ` (Excel dòng ${row.src.row})` : ''}`;
const qtyCell = row => cellOf(row, 'qty') ? `ô ${cellOf(row, 'qty')}` : 'cột khối lượng';
const contentCell = row => cellOf(row, 'content') ? `ô ${cellOf(row, 'content')}` : 'cột nội dung';
const qtyText = q => `${q.name}: ${q.qty}${q.unit ? ' ' + q.unit : ''}${q.note ? ` (${q.note})` : ''}`;

/* "hố khoan mố M1 (Cầu số 2)" -> [{ key: 'M1-CS2', label: 'mố M1 (Cầu số 2)', bridge: 'Cầu số 2' }].
   Một câu có thể ghi nhiều hố: "hố khoan mố M2 (Cầu số 1), M1 (Cầu số 2)". Hố không ghi mố/trụ thì
   suy theo mã (M: mố, T: trụ). */
const HOLE_RE = /(mố|trụ)?\s*(?<!\p{L})([A-ZĐ]+\d+)\s*\(\s*cầu\s*số\s*(\d+)\s*\)/giu;
function holesOf(text) {
  const s = nfc(text), at = s.search(/hố khoan/i);
  if (at < 0) return [];
  const found = [];
  for (const m of s.slice(at).matchAll(HOLE_RE)) {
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
function geoDayItems(row, teams) {
  const holes = drilled(row);
  return [
    ...diaryLines(row, teams).map(name => ({ name, unit: '', qty: '' })),
    ...geoQty(row).map(q => {
      if (q.head) {
        const hole = qtyHole(q, holes);
        return { name: hole ? `Hố khoan ${hole.label}:` : `${q.bridge}:`, unit: '', qty: '', bold: true };
      }
      return { name: q.note ? `${q.name} (${q.note})` : q.name, unit: q.unit, qty: q.qty };
    }),
  ];
}

/* Dòng công việc trong nhật ký: bỏ dòng chỉ để tạo biên bản, tách câu khoan nhiều hố, ghi tên đội, gộp hai dòng
   nghiệm thu cùng một hố (lấy mẫu, chiều dài khoan) và bỏ phần liệt kê sau dấu hai chấm. */
function diaryLines(row, teams) {
  const out = [];
  for (const raw of lines(row.content)) {
    if (RECORD_ONLY.test(nfc(raw))) continue;
    const line = plainText(raw).replace(/\s*\(biên bản\)/i, '');
    const holes = holesOf(line);
    if (isAccept(line) && holes.length) {
      const short = line.split(':')[0].trim();
      if (!out.includes(short)) out.push(short);
      continue;
    }
    if (!holes.length || !/khoan khảo sát hố khoan/i.test(line)) { out.push(line); continue; }
    const list = [...line.matchAll(HOLE_RE)].filter(m => m.index >= line.search(/hố khoan/i));
    const before = line.slice(0, list[0].index), after = line.slice(list.at(-1).index + list.at(-1)[0].length);
    for (const hole of holes) {
      const text = `${before.trimEnd()} ${hole.label}${after}`, team = teamOf(teams, hole.bridge);
      out.push(team ? `${team.no} ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text);
    }
  }
  return out;
}

/* Nhật ký ngày khoan dài quá một trang: từ mục III đến chữ ký đi liền nhau, không bỏ tiêu đề ở cuối trang. */
function fillGeoDiaryXml(doc, row, teams) {
  const items = geoDayItems(row, teams);
  fillDiaryXml(doc, row, items);
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const work = kids(kids(body, 'tbl').find(t => textOf(t).includes('Nội dung công việc')), 'tr');
  setFlag(work[0], 'trPr', 'tblHeader');               // bảng sang trang thì lặp lại tiêu đề
  work.forEach(tr => setFlag(tr, 'trPr', 'cantSplit'));
  items.forEach((it, i) => { if (it.bold) [...work[i + 1].getElementsByTagNameNS(W, 'r')].forEach(boldRun); });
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

function boldRun(r) {
  const pr = kid(r, 'rPr') || r.insertBefore(r.ownerDocument.createElementNS(W, 'w:rPr'), r.firstChild);
  if (kid(pr, 'b')) pr.removeChild(kid(pr, 'b'));
  const before = kid(pr, 'rFonts') || kid(pr, 'rStyle');       // lược đồ OOXML: b đứng sau rStyle, rFonts
  pr.insertBefore(r.ownerDocument.createElementNS(W, 'w:b'), before ? before.nextSibling : pr.firstChild);
}

/* Các hố được khoan trong ngày (không tính dòng nghiệm thu). */
function drilled(row) {
  const found = new Map();
  for (const line of lines(row.content)) {
    if (isAccept(line) || !/khoan khảo sát hố khoan/i.test(nfc(line))) continue;
    const water = /dưới\s+nước/i.test(nfc(line));
    for (const hole of holesOf(line)) found.set(hole.key, { ...hole, water });
  }
  return [...found.values()];
}

/* Lỗi của một dòng lịch: { short (nhãn trong bảng), text (sai ở đâu, sai gì, cách sửa) }. */
function geoRowProblems(row) {
  const out = [], items = geoQty(row).filter(q => !q.head);
  const at = `${cap(qtyCell(row))}, ${rowPlace(row)}`;
  for (const q of items.filter(q => !q.key || parseNum(q.qty) === null))
    out.push({ short: 'Có dòng khối lượng không nhận ra', text: `${at}: không đọc được dòng "${q.name}". `
      + 'Cách sửa: mỗi chỉ tiêu một dòng dạng "Số mét khoan: 30m", "Số mẫu đất: 15 mẫu (12 nguyên dạng, 3 không nguyên dạng)", '
      + '"Thí nghiệm SPT: 8 lần", "Thí nghiệm VST: 7 lần"; ngày khoan nhiều hố thì đặt dòng "* Cầu số n" trước khối lượng của từng hố.' });
  const good = items.filter(q => q.key && parseNum(q.qty) !== null);
  const holes = drilled(row), groups = new Map();
  for (const q of good) groups.set(q.bridge || '', [...(groups.get(q.bridge || '') || []), q]);
  for (const [bridge, list] of groups) {
    const cand = bridge ? holes.filter(h => h.bridge === bridge) : holes;
    if (cand.length === 1) continue;
    const what = list.map(qtyText).join('; ');
    if (!cand.length) {
      out.push({ short: bridge ? `Không rõ khối lượng ${bridge} của hố nào` : 'Không rõ khối lượng của hố nào',
        text: `${at}: có khối lượng${bridge ? ' ' + bridge : ''} (${what}) nhưng ${contentCell(row)} không có dòng `
          + `"Khoan khảo sát hố khoan …${bridge ? ` (${bridge})` : ''}" hay "Tiếp tục khoan khảo sát hố khoan …"${bridge ? ' của cầu này' : ''}, `
          + `nên khối lượng này không được tính cho hố nào. Cách sửa: thêm dòng khoan của hố nhận khối lượng này vào ${contentCell(row)}; `
          + `nếu khối lượng ghi nhầm thì xoá khỏi ${qtyCell(row)}.` });
    } else if (bridge) {
      out.push({ short: `Không rõ khối lượng ${bridge} của hố nào`,
        text: `${at}: nhóm "* ${bridge}" ứng với ${cand.length} hố cùng cầu (${cand.map(h => h.label).join(', ')}) nên không chia được. `
          + 'Cách sửa: khối lượng hai hố cùng cầu khoan cùng ngày phải sửa tay trong biên bản của từng hố.' });
    } else {
      out.push({ short: 'Khoan nhiều hố trong một ngày — chia khối lượng bằng dòng "* Cầu số n"',
        text: `${at}: trong ngày khoan ${cand.length} hố (${cand.map(h => h.label).join(', ')}) nhưng khối lượng không chia theo cầu. `
          + `Cách sửa: đặt dòng "* ${cand[0].bridge}" trước khối lượng của hố ${cand[0].label}, tương tự cho các hố còn lại.` });
    }
  }
  for (const q of good.filter(q => q.key === 'samples' && q.nd !== undefined && q.nd + q.knd !== parseNum(q.qty)))
    out.push({ short: 'Số mẫu không khớp', text: `${at}: "${qtyText(q)}" có ${q.nd} nguyên dạng + ${q.knd} không nguyên dạng = `
      + `${q.nd + q.knd}, khác tổng ${q.qty}. Cách sửa: sửa lại tổng số mẫu hoặc số từng loại.` });
  return out;
}
const geoRowWarning = row => geoRowProblems(row)[0]?.short || '';

/* Cộng khối lượng khoan của một hố (hole = null: mọi hố) từ đầu lịch đến dòng upto. */
/* sum.nd/knd: số mẫu nguyên dạng / không nguyên dạng ghi trong Excel; split = mọi dòng mẫu đều ghi rõ. */
/* sum.land / sum.water: mét khoan trên cạn / dưới nước (dòng khoan ghi "dưới nước").
   days: mét khoan từng ngày; unsplit: dòng mẫu không ghi rõ loại; doubtful: dòng lịch có lỗi khối lượng. */
function holeTotals(schedule, key, upto) {
  const sum = { meters: 0, samples: 0, vst: 0, spt: 0, nd: 0, knd: 0, land: 0, water: 0 }, doubtful = [], days = [], unsplit = [];
  const add = (k, n) => { sum[k] = Math.round((sum[k] + n) * 1e4) / 1e4; };
  let split = true, any = false;
  for (let i = 0; i <= upto; i++) {
    const row = schedule[i], holes = drilled(row);
    if (key && !holes.some(h => h.key === key)) continue;
    if (geoRowWarning(row)) doubtful.push(i);
    for (const q of geoQty(row)) {
      const n = parseNum(q.qty);
      if (!q.key || n === null) continue;
      const hole = qtyHole(q, holes);
      if (key && hole?.key !== key) continue;   // khối lượng của hố khác, hoặc không chia được
      add(q.key, n);
      if (q.key === 'meters') { add(hole?.water ? 'water' : 'land', n); days.push({ i, n }); }
      if (q.key !== 'samples') continue;
      any = true;
      if (q.nd === undefined || q.nd + q.knd !== n) { split = false; unsplit.push({ i, q }); }
      else { sum.nd += q.nd; sum.knd += q.knd; }
    }
  }
  return { sum, doubtful, days, unsplit, split: any && split };
}

/* Mẫu nguyên dạng / không nguyên dạng của một hố: theo Excel nếu mọi dòng mẫu ghi rõ loại,
   không thì nguyên dạng = số lần VST, không nguyên dạng = số lần SPT (người dùng chốt). */
const sampleKinds = ({ sum, split }) => split ? { nd: sum.nd, knd: sum.knd, exact: true } : { nd: sum.vst, knd: sum.spt, exact: false };

/* Cộng loại mẫu của mọi hố khoan tính đến dòng upto. */
function allSampleKinds(schedule, upto) {
  const keys = new Set();
  for (let i = 0; i <= upto; i++) drilled(schedule[i]).forEach(h => keys.add(h.key));
  const out = { nd: 0, knd: 0 };
  for (const key of keys) { const k = sampleKinds(holeTotals(schedule, key, upto)); out.nd += k.nd; out.knd += k.knd; }
  return out;
}

/* "Khoan xoay … ở trên cạn / dưới nước": theo dòng khoan trong lịch. */
const placeOf = sum => sum.water && !sum.land ? 'dưới nước' : sum.water ? 'trên cạn và dưới nước' : 'trên cạn';
const doubtText = (schedule, rows) => `khối lượng ${rows.map(i => rowPlace(schedule[i])).join(', ')} có lỗi (xem mục của ${rows.length > 1 ? 'các ngày' : 'ngày'} đó trong danh sách này)`;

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
    const r = { ...r0 }, xr = r0['#'];
    for (const k of [c.from, c.to, c.thick]) if (k && num(r[k]) !== null) r[k] = num(r[k]);
    // Một lớp bắt đầu ở dòng có đủ "Từ" và "Đến"; các dòng ngay dưới là phần nối của lớp đó.
    if (typeof r[c.from] === 'number' && typeof r[c.to] === 'number')
      layers.push({ no: [], from: r[c.from], to: r[c.to], layer: [], material: [], thick: r[c.thick], note: [],
        cells: xr ? { from: c.from + xr, to: c.to + xr, thick: (c.thick || '') + xr } : null });
    const last = layers[layers.length - 1];
    if (!last) continue;
    for (const k of ['no', 'layer', 'material', 'note']) if (text(r[c[k]])) last[k].push(text(r[c[k]]));
  }
  return layers.map(l => ({
    no: l.no.join('\n'), from: fmtDepth(l.from), to: fmtDepth(l.to), layer: l.layer.join(' '),
    material: l.material.join('\n'), thick: typeof l.thick === 'number' ? fmtDepth(l.thick) : text(l.thick), note: l.note.join(' '),
    ...(l.cells ? { cells: l.cells } : {}),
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
    const all = recordLines(row), accepted = all.filter(isAccept);
    const own = new Map(), kinds = Object.keys(NT_KINDS).filter(k => all.some(l => ntKind(l) === k));
    for (const line of accepted) {
      const type = geoType(line), hole = holeOf(line);
      if (type !== 'NT') own.set(`${row.id}|${type}|${hole.key}`, { type, hole, line });
    }
    const list = [...own].map(([key, ref]) => ({ key, i, ...ref }));
    for (const kind of kinds) list.push({ key: `${row.id}|NT|${kind}`, i, type: 'NT', kind });
    if (!list.length || accepted.some(l => geoType(l) === 'NT' && !ntKind(l))) list.push({ key: `${row.id}|NT`, i, type: 'NT' });
    for (const ref of list) {
      count[ref.type] = (count[ref.type] || 0) + 1;
      refs.push({ ...ref, number: String(count[ref.type]).padStart(2, '0') });
    }
  });
  return refs;
}

const geoSubject = (line, type) => cap(plainText(line).replace(/^nghiệm thu\s+/i, '').split(':')[0].replace(/[.;]+$/, '').trim())
  + (type === 'LMVL' ? ': lấy mẫu vật liệu.' : type === 'NTTP' || type === 'NTLLK' ? '.' : '');

/* kinds = { nd, knd }: thêm hai dòng con mẫu nguyên dạng / không nguyên dạng dưới dòng số mẫu. */
function drillItems(sum, depthName, kinds) {
  const items = [
    { name: depthName, unit: 'Mét', qty: fmtDepth(sum.meters) },
    { name: 'Số mẫu đất lấy ngoài hiện trường', unit: 'Mẫu', qty: String(sum.samples) },
    ...(kinds ? [
      { name: '- Mẫu nguyên dạng', unit: 'Mẫu', qty: String(kinds.nd), sub: true },
      { name: '- Mẫu không nguyên dạng', unit: 'Mẫu', qty: String(kinds.knd), sub: true },
    ] : []),
    { name: 'Thí nghiệm xuyên tiêu chuẩn SPT. Cấp đất đá cấp I-III', unit: 'Lần', qty: String(sum.spt) },
  ];
  if (sum.vst) items.push({ name: 'Thí nghiệm cắt cánh VST', unit: 'Lần', qty: String(sum.vst) });
  return items;
}

/* Nội dung đề xuất cho một biên bản. data = { schedule, holes, sheets, info }. */
function geoSuggest(data, ref) {
  const { schedule, holes = {}, sheets = {} } = data;
  const row = schedule[ref.i], warnings = [];
  const head = { number: ref.number, numberEdited: false, date: row.date, start: row.date, end: row.date, warnings };

  if (ref.kind) return ntSuggest(data, ref, head);
  if (ref.type === 'NT') {
    const accepted = recordLines(row).filter(l => isAccept(l) && geoType(l) === 'NT' && !ntKind(l));
    const checks = lines(row.content).filter(l => /^kiểm tra/i.test(nfc(l)));
    const source = accepted.length ? accepted : checks.length ? checks : lines(row.content);
    const subjects = source.map(l => cap(baseName(l.replace(/\s*\(biên bản\)/i, ''))));
    let items = subjects.map(name => ({ name, unit: '', qty: '' }));
    if (accepted.some(l => /hoàn thành/i.test(nfc(l)))) {
      const { sum, doubtful } = holeTotals(schedule, null, ref.i);
      const kinds = allSampleKinds(schedule, ref.i);
      items = drillItems(sum, 'Khoan xoay bơm rửa để lấy mẫu ở trên cạn. Cấp đất đá I-III', kinds);
      if (kinds.nd + kinds.knd !== sum.samples)
        warnings.push(`Mẫu nguyên dạng + không nguyên dạng của các hố (${kinds.nd} + ${kinds.knd} = ${kinds.nd + kinds.knd}) khác tổng số mẫu `
          + `${sum.samples}. Cách sửa: xem mục số mẫu của từng hố và khối lượng chưa rõ hố trong danh sách này, hoặc sửa hai dòng này trong biên bản.`);
      if (sum.water) {        // có hố khoan dưới nước: tách mét khoan theo nơi khoan
        const rows = [['dưới nước', sum.water]];
        if (sum.land) rows.unshift(['trên cạn', sum.land]);
        items.splice(0, 1, ...rows.map(([place, n]) => ({ name: `Khoan xoay bơm rửa để lấy mẫu ở ${place}. Cấp đất đá I-III`, unit: 'Mét', qty: fmtDepth(n) })));
      }
      if (doubtful.length) warnings.push(`Tổng khối lượng tính cả ${doubtText(schedule, doubtful)}, nên có thể sai. Cách sửa: sửa các ngày đó rồi nhập lại Excel.`);
    }
    for (const line of source.filter(l => /địa hình/i.test(nfc(l))))
      warnings.push(`${cap(contentCell(row))}, ${rowPlace(row)}: ghi "${line}" trong hồ sơ địa chất. Cách sửa: đổi "địa hình" thành "địa chất".`);
    return { ...head, subjects: subjects.join('\n'), group: 'Khảo sát địa chất', items, conclusions: subjects.join('\n') };
  }

  const { hole } = ref;
  const base = { ...head, subjects: geoSubject(ref.line, ref.type) };
  const totals = holeTotals(schedule, hole.key, ref.i), { sum, doubtful } = totals;
  if (doubtful.length) warnings.push(`Ngày khoan hố ${hole.label}: ${doubtText(schedule, doubtful)}, nên số của hố này có thể thiếu.`);
  if (!sum.meters) warnings.push(`Không tìm thấy mét khoan của hố ${hole.label} trong lịch tính đến ${rowPlace(row)}. `
    + `Cách sửa: kiểm tra các ngày khoan có dòng "Khoan khảo sát hố khoan ${hole.label}" và khối lượng "Số mét khoan" đi kèm (nếu ngày đó khoan nhiều hố thì dưới đúng dòng "* ${hole.bridge}").`);

  if (ref.type === 'LMVL') {
    // Excel ghi rõ "(12 nguyên dạng, 3 không nguyên dạng)" ở mọi dòng mẫu của hố thì lấy theo đó.
    // Không thì: nguyên dạng = số lần VST, không nguyên dạng = số lần SPT (người dùng chốt, sửa tay được).
    const { split, unsplit } = totals, { nd, knd } = sampleKinds(totals);
    if (split) { /* lấy theo Excel */ }
    else if (sum.nd + sum.knd > 0 || sum.vst + sum.spt !== sum.samples) {
      // Cả hố không ghi loại mẫu và VST + SPT = số mẫu: đúng quy tắc đã chốt, không cần nhắc.
      const where = unsplit.map(({ i, q }) => `${qtyCell(schedule[i])} (${ddmm(schedule[i].date)}: "${qtyText(q)}")`).join(', ');
      warnings.push(`Số mẫu hố ${hole.label} chưa ghi rõ loại ở ${where}, nên biên bản đang tạm tính nguyên dạng = số lần VST (${sum.vst}), `
        + `không nguyên dạng = số lần SPT (${sum.spt})${sum.vst + sum.spt !== sum.samples ? `, cộng lại ${sum.vst + sum.spt} khác tổng ${sum.samples} mẫu` : ''}. `
        + 'Cách sửa: ghi dạng "8 mẫu (7 nguyên dạng, 1 không nguyên dạng)" ở các ô đó, hoặc sửa số mẫu trong biên bản.');
    }
    return { ...base, samples: [{ hole: cap(hole.label), nd: String(nd), knd: String(knd), total: String(sum.samples) }] };
  }
  if (ref.type === 'NTTP') {
    const depth = `Khoan xoay bơm rửa để lấy mẫu ở ${placeOf(sum)}. Độ sâu hố khoan từ 0,0m đến ${fmtDepth(sum.meters)}m. Cấp đất đá I-III`;
    return {
      ...base, hangMuc: hole.bridge, group: '',
      items: drillItems(sum, depth, sampleKinds(totals)), conclusions: `Khảo sát địa chất hố khoan ${hole.label}`,
    };
  }
  const layers = structuredClone(holes[hole.key] || []).map((l, k) => ({ ...l, no: String(k + 1), layer: plainText(l.layer), material: plainText(l.material) }));
  const sheet = `Sheet "Bảng ${hole.key}"`, cell = (l, k) => l.cells?.[k] ? `ô ${l.cells[k]}` : `lớp ${l.from} → ${l.to}`;
  if (!layers.length) warnings.push(`Không có ${sheet.toLowerCase()} trong Excel (hoặc sheet không có dòng tiêu đề "Lần thứ", "Độ sâu"). `
    + `Cách sửa: thêm sheet tên đúng "Bảng ${hole.key}" theo bố cục bảng lấp, hoặc nhập bảng lấp bằng tay trong biên bản này.`);
  const quoted = /["“]\s*bảng\s+([A-ZĐ]+\d+\s*-\s*CS\s*\d+)\s*["”]/i.exec(nfc(ref.line));
  if (quoted && quoted[1].replace(/\s/g, '').toUpperCase() !== hole.key)
    warnings.push(`${cap(contentCell(row))}, ${rowPlace(row)}: ghi "Bảng ${quoted[1]}" cho hố ${hole.label}; biên bản lấy theo sheet "Bảng ${hole.key}". `
      + `Cách sửa: đổi chữ trong ô thành "Bảng ${hole.key}".`);
  layers.forEach((l, k) => {
    const from = parseNum(l.from), to = parseNum(l.to), thick = parseNum(l.thick);
    if (from !== null && to !== null && thick !== null && Math.abs(Math.abs(to - from) - thick) > 0.001)
      warnings.push(`${sheet}, ${cell(l, 'thick')}: lớp ${l.from} → ${l.to} ghi bề dày ${l.thick} m, nhưng khoảng này dày ${fmtDepth(Math.abs(to - from))} m. `
        + `Cách sửa: sửa ${cell(l, 'thick')} thành ${fmtDepth(Math.abs(to - from))} (hoặc sửa độ sâu nếu bề dày đúng).`);
    const next = layers[k + 1];
    if (next && to !== null && parseNum(next.from) !== null && Math.abs(to - parseNum(next.from)) > 0.001)
      warnings.push(`${sheet}: lớp trên kết thúc ở ${l.to} (${cell(l, 'to')}) nhưng lớp dưới bắt đầu ở ${next.from} (${cell(next, 'from')}). `
        + 'Cách sửa: hai ô này phải bằng nhau.');
  });
  const top = layers.length ? parseNum(layers[0].from) : null;
  if (top !== null && sum.meters && Math.abs(Math.abs(top) - sum.meters) > 0.001) {
    const days = totals.days.map(d => `${ddmm(schedule[d.i].date)}: ${fmtDepth(d.n)} m`).join('; ');
    warnings.push(`${sheet} bắt đầu ở ${layers[0].from} m (${cell(layers[0], 'from')}) nhưng lịch chỉ ghi ${fmtDepth(sum.meters)} m khoan cho hố ${hole.label}`
      + `${days ? ` (${days})` : ''}. Cách sửa: nếu hố sâu ${fmtDepth(Math.abs(top))} m thì bổ sung ngày khoan hoặc mét khoan còn thiếu trong lịch; `
      + 'nếu lịch đúng thì sửa độ sâu trong bảng lấp.');
  }
  return { ...base, hangMuc: hole.bridge, holeLabel: hole.label, time: sheets.times?.[hole.key] || '', fillDate: row.date, layers };
}

/* Hố có ngày khoan nhưng không có biên bản nghiệm thu nào. */
function geoHoleProblems(schedule, refs) {
  const done = new Set(refs.filter(r => r.hole).map(r => r.hole.key)), seen = new Map();
  schedule.forEach(row => drilled(row).forEach(h => {
    if (!done.has(h.key)) seen.set(h.key, { hole: h, rows: [...(seen.get(h.key)?.rows || []), row] });
  }));
  return [...seen.values()].map(({ hole, rows }) => ({
    where: `Hố ${hole.label}`,
    text: `Hố ${hole.label} khoan ${rows.map(r => ddmm(r.date)).join(', ')} nhưng không có biên bản nghiệm thu. Cách sửa: ở ngày nghiệm thu, `
      + `thêm các dòng "Nghiệm thu … hố khoan ${hole.label} …" vào cột nội dung và đánh dấu cột N.THU.`,
  }));
}

/* ---------- Thế vào mẫu ---------- */
const isPageBreak = el => [...el.getElementsByTagNameNS(W, 'br')].some(b => b.getAttributeNS(W, 'type') === 'page');

/* File mẫu địa chất chứa nhiều biên bản cách nhau bằng ngắt trang: chỉ giữ biên bản có số /<đuôi>
   (và có tên title, khi nhiều biên bản cùng đuôi). */
function keepBlock(doc, suffix, title = '') {
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const blocks = [[]], breaks = [];
  for (const node of [...body.children]) {
    if (node.localName === 'sectPr') continue;
    if (node.localName === 'p' && isPageBreak(node)) { breaks.push(node); blocks.push([]); continue; }
    blocks[blocks.length - 1].push(node);
  }
  const re = new RegExp('/\\s*' + suffix + '(?![A-Z])');
  const keep = need(blocks.find(b => b.some(node => re.test(textOf(node)))
    && (!title || b.some(node => node.localName === 'p' && textOf(node).includes(title)))), `biên bản số …/${suffix} ${title}`.trim());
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
  const nos = itemNos(rec.items);
  fillRows(table, proto, trs.slice(2), rec.items.map((it, i) => [nos[i], it.name, it.unit, it.qty]));
  keepSignature(body, table);
}

function fillBackfillXml(doc, rec) {
  const body = fillGeoHead(doc, rec, 'NTLLK');
  const done = need(kids(body, 'p').find(p => textOf(p).includes('Khối lượng thực hiện') && hlRuns(p).length), 'thời điểm lấp hố khoan');
  // Ghi đè cả phần đuôi sau "lấp hố khoan" (kể cả chữ giờ, ngày không tô vàng trong mẫu), để không còn sót giờ cũ.
  const doneText = `${rec.holeLabel} vào lúc ${rec.time.trim() || '…… giờ …… phút'}: Ngày ${dmy(rec.fillDate || rec.date)}`;
  const tail = /lấp hố khoan\s*(\S[\s\S]*)$/i;
  if (tail.test(tNodes(done).map(t => t.textContent).join('').normalize('NFC'))) {
    hlRuns(done).slice(1).forEach(r => r.parentNode.removeChild(r));
    replaceAcross(tNodes(done), tail, doneText);
  }
  if (!textOf(done).includes(doneText)) fillPara(done, doneText);   // mẫu gõ kiểu khác: thế như cũ
  const concl = need(kids(body, 'p').find(p => /Chấp (nhận|thuận) nghiệm thu/.test(textOf(p)) && hlRuns(p).length), 'phần kết luận');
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
