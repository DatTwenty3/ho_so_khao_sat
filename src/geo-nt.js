/* Địa chất: 7 biên bản chung (số …/NT) và các sheet dữ liệu đi kèm lịch (Nhân sự, Máy móc, Phòng TN, Tọa độ,
   Khối lượng HĐ). Thiếu sheet nào thì để trống và nhắc, không tự điền. */
'use strict';

/* Thứ tự ở đây là thứ tự đánh số khi một ngày có nhiều biên bản. title: chữ nhận ra biên bản trong file mẫu. */
const NT_KINDS = {
  NS: { name: 'Nhân sự, máy móc', title: 'KIỂM TRA NHÂN SỰ' },
  PTN: { name: 'Phòng thí nghiệm', title: 'KIỂM TRA PHÒNG THÍ NGHIỆM' },
  TD: { name: 'Tọa độ, cao độ hố khoan', title: 'XÁC ĐỊNH TỌA ĐỘ' },
  HT: { name: 'Khảo sát ngoài hiện trường', title: 'KHẢO SÁT NGOÀI HIỆN TRƯỜNG' },
  BG: { name: 'Bàn giao mẫu', title: 'BÀN GIAO MẪU' },
  TN: { name: 'Thí nghiệm trong phòng', title: 'CÔNG TÁC THÍ NGHIỆM TRONG PHÒNG' },
  KL: { name: 'Khối lượng hoàn thành', title: 'NGHIỆM THU KHỐI LƯỢNG HOÀN THÀNH' },
};

/* Dòng "Biên bản: …" trong lịch chỉ tạo biên bản, không ghi vào nhật ký. */
const RECORD_ONLY = /^biên\s+bản\s*:\s*/i;
const recordLines = row => lines(row.content).map(l => nfc(l).replace(RECORD_ONLY, ''));

function ntKind(line) {
  const s = nfc(line);
  if (isAccept(s) && holeOf(s)) return '';
  if (/bàn giao mẫu/i.test(s)) return 'BG';
  if (/(tọa|toạ) độ/i.test(s)) return 'TD';
  if (/^nghiệm thu.*thí nghiệm trong phòng/i.test(s)) return 'TN';
  if (/^kiểm tra.*phòng\s+(TN|thí nghiệm)/i.test(s)) return 'PTN';
  if (/^(kiểm tra|nghiệm thu).*nhân sự/i.test(s)) return 'NS';
  if (/^nghiệm thu.*hoàn thành/i.test(s)) return /hiện trường/i.test(s) ? 'HT' : 'KL';
  return '';
}

/* ---------- Đọc sheet ---------- */
const cellText = v => String(v ?? '').trim();
const cellNum = v => typeof v === 'number' ? v : cellText(v) ? parseNum(cellText(v)) : null;
const isNum = v => typeof v === 'number' && Number.isFinite(v);

/* Bảng trong sheet: dòng tiêu đề là dòng có đủ các ô bắt buộc. fields = { khoá: chữ đầu ô tiêu đề (in hoa) }. */
function sheetTable(rows, fields, must) {
  const norm = v => nfc(v).replace(/\s+/g, ' ').trim().toUpperCase();
  for (const [hi, r] of rows.entries()) {
    const cols = {};
    for (const [key, words] of Object.entries(fields)) {
      const find = ok => Object.keys(r).find(k => [].concat(words).some(w => ok(norm(r[k]), w)));
      cols[key] = find((v, w) => v === w) || find((v, w) => w.length > 1 && v.startsWith(w));   // cột X, Y, H phải đúng hẳn
    }
    if (must.some(k => !cols[k])) continue;
    return rows.slice(hi + 1).map(x => Object.fromEntries(Object.keys(fields).map(k => [k, cols[k] ? x[cols[k]] : ''])));
  }
  return null;
}
const twoDigits = v => isNum(v) && Number.isInteger(v) && v >= 0 ? String(v).padStart(2, '0') : isNum(v) ? fmtNum(v, '') : cellText(v);
const bridgeNums = s => [...nfc(s).matchAll(/cầu\s*số\s*(\d+)/gi)].map(m => m[1]);

const SHEET_READERS = {
  'NHÂN SỰ': ['teams', rows => {
    const list = sheetTable(rows, { team: 'ĐỘI', bridges: 'CẦU', name: 'HỌ VÀ TÊN', role: 'CHỨC DANH', note: 'GHI CHÚ' }, ['team', 'name']);
    const teams = [];
    for (const r of list || []) {
      const no = isNum(r.team) ? `Đội ${r.team}` : cellText(r.team);
      if (no && teams.at(-1)?.no !== no) teams.push({ no, bridges: '', rows: [] });
      const team = teams.at(-1);
      if (!team) continue;
      if (!team.bridges) team.bridges = cellText(r.bridges);
      if (cellText(r.name)) team.rows.push({ name: cellText(r.name), role: cellText(r.role), note: cellText(r.note) });
    }
    return list && teams;
  }],
  'MÁY MÓC': ['machines', rows => sheetTable(rows, { name: ['TÊN', 'LOẠI'], unit: 'ĐƠN VỊ', qty: 'SỐ LƯỢNG', quality: 'CHẤT LƯỢNG', check: ['THỜI HẠN', 'KIỂM ĐỊNH'] }, ['name', 'qty'])
    ?.filter(r => cellText(r.name)).map(r => ({ name: cellText(r.name), unit: cellText(r.unit), qty: twoDigits(r.qty), quality: cellText(r.quality), check: cellText(r.check) }))],
  'PHÒNG TN': ['lab', rows => {
    const value = re => {
      for (const r of rows) {
        const ks = Object.keys(r), at = ks.findIndex(k => re.test(nfc(r[k]).trim()));
        if (at >= 0) return cellText(r[ks.slice(at + 1).find(k => cellText(r[k]))]);
      }
      return '';
    };
    const staff = [];
    for (const r of sheetTable(rows, { name: 'HỌ VÀ TÊN', title: 'DANH XƯNG', role: 'CHỨC DANH', note: 'GHI CHÚ' }, ['name', 'role']) || []) {
      if (!cellText(r.name) || !cellText(r.role) || /^tên thiết bị/i.test(nfc(r.name).trim())) break;               // hết danh sách người, sang bảng thiết bị
      staff.push({ name: cellText(r.name), title: cellText(r.title), role: cellText(r.role), note: cellText(r.note) });
    }
    const devices = (sheetTable(rows, { no: ['TT', 'STT'], name: 'TÊN THIẾT BỊ', unit: 'ĐƠN VỊ', qty: 'SỐ LƯỢNG', quality: 'CHẤT LƯỢNG', note: 'GHI CHÚ' }, ['no', 'name']) || [])
      .filter(r => cellText(r.name)).map(r => ({ no: cellText(r.no), name: cellText(r.name), unit: cellText(r.unit), qty: twoDigits(r.qty), quality: cellText(r.quality), note: cellText(r.note) }));
    return { name: value(/^tên phòng/i), code: value(/^mã phòng/i), cert: value(/^giấy chứng nhận$/i),
      manpower: value(/^nhân lực ghi nhật ký/i), equipment: value(/^thiết bị ghi nhật ký/i), staff, devices };
  }],
  'TỌA ĐỘ': ['points', rows => sheetTable(rows, { hole: ['HỐ', 'KÝ HIỆU'], bridge: 'CẦU', x: 'X', y: 'Y', h: 'H' }, ['hole', 'bridge', 'x', 'y'])
    ?.filter(r => cellText(r.hole)).map(r => ({ hole: cellText(r.hole).toUpperCase(), bridge: isNum(r.bridge) ? `Cầu số ${r.bridge}` : cellText(r.bridge), x: r.x ?? '', y: r.y ?? '', h: r.h ?? '' }))],
  'KHỐI LƯỢNG HĐ': ['works', rows => sheetTable(rows, { no: 'STT', name: 'MÔ TẢ', unit: 'ĐƠN VỊ', contract: 'THEO H', done: 'THỰC HIỆN', source: 'LẤY TỪ LỊCH' }, ['no', 'name', 'contract'])
    ?.filter(r => cellText(r.name)).map(r => ({ no: cellText(r.no), name: cellText(r.name), unit: cellText(r.unit), contract: cellNum(r.contract), done: cellNum(r.done), source: cellText(r.source) }))],
};

function dataSheets(sheets) {
  const out = {};
  for (const { name, rows } of sheets.slice(1)) {
    const hole = /^bảng\s+([A-ZĐ]+\d+)\s*-\s*CS\s*(\d+)/i.exec(nfc(name).trim());
    if (hole) {                             // ô "Giờ lấp" phía trên bảng lấp, giá trị ở ô bên phải
      for (const r of rows) {
        const ks = Object.keys(r), at = ks.findIndex(k => /^giờ lấp/i.test(nfc(r[k]).trim()));
        const time = at < 0 ? '' : cellText(r[ks.slice(at + 1).find(k => cellText(r[k]))]);
        if (time) (out.times ||= {})[`${hole[1].toUpperCase()}-CS${hole[2]}`] = time;
      }
      continue;
    }
    const reader = SHEET_READERS[nfc(name).trim().toUpperCase().replace('TOẠ', 'TỌA')];
    const data = reader && reader[1](rows);
    if (data) out[reader[0]] = data;
  }
  return out;
}

/* Ghi lại đúng bố cục mà dataSheets đọc được. */
function dataSheetRows(data = {}) {
  const head = v => ({ v, s: 1 }), text = v => ({ v: v ?? '', s: 2 }), mid = v => ({ v: v ?? '', s: 3 });
  const out = [], add = (name, widths, rows) => out.push({ name, widths, rows });
  if (data.teams) add('Nhân sự', [9, 34, 26, 24, 44], [['Đội', 'Cầu phụ trách', 'Họ và tên', 'Chức danh', 'Ghi chú'].map(head),
    ...data.teams.flatMap(t => (t.rows.length ? t.rows : [{ name: '', role: '', note: '' }]).map((r, i) => [mid(t.no), text(i ? '' : t.bridges), text(r.name), text(r.role), text(r.note)]))]);
  if (data.machines) add('Máy móc', [44, 10, 11, 12, 20], [['Tên máy móc, thiết bị', 'Đơn vị', 'Số lượng', 'Chất lượng', 'Thời hạn kiểm định'].map(head),
    ...data.machines.map(r => [text(r.name), mid(r.unit), mid(r.qty), mid(r.quality), mid(r.check)])]);
  if (data.lab) { const l = data.lab; add('Phòng TN', [24, 60, 26, 12, 12, 14], [
    [head('Tên phòng'), text(l.name)], [head('Mã phòng'), text(l.code)], [head('Giấy chứng nhận'), text(l.cert)],
    [head('Nhân lực ghi nhật ký'), text(l.manpower)], [head('Thiết bị ghi nhật ký'), text(l.equipment)], [],
    ['Danh xưng', 'Họ và tên', 'Chức danh', 'Ghi chú'].map(head), ...l.staff.map(r => [mid(r.title), text(r.name), text(r.role), text(r.note)]), [],
    ['TT', 'Tên thiết bị', 'Đơn vị', 'Số lượng', 'Chất lượng', 'Ghi chú'].map(head),
    ...l.devices.map(r => [mid(r.no), text(r.name), mid(r.unit), mid(r.qty), mid(r.quality), text(r.note)])]); }
  if (data.points) add('Tọa độ', [12, 14, 18, 18, 12], [['Hố khoan', 'Cầu', 'X', 'Y', 'H'].map(head),
    ...data.points.map(r => [mid(r.hole), mid(r.bridge), mid(r.x), mid(r.y), mid(r.h)])]);
  if (data.works) add('Khối lượng HĐ', [9, 74, 18, 16, 14, 26], [['STT', 'Mô tả công việc', 'Đơn vị', 'Theo hợp đồng', 'Thực hiện', 'Lấy từ lịch'].map(head),
    ...data.works.map(r => [mid(r.no), text(r.name), mid(r.unit), mid(r.contract), mid(r.done), text(r.source)])]);
  return out;
}

/* ---------- Khối lượng ---------- */
/* Hố khoan xếp theo cầu rồi theo mã, kèm khối lượng cộng dồn đến dòng upto. */
function holeList(schedule, upto) {
  const found = new Map();
  for (let i = 0; i <= upto; i++) drilled(schedule[i]).forEach(h => found.set(h.key, h));
  return [...found.values()].map(h => ({ ...h, totals: holeTotals(schedule, h.key, upto) }))
    .sort((a, b) => a.bridge.localeCompare(b.bridge, 'vi', { numeric: true }) || a.key.localeCompare(b.key, 'vi', { numeric: true }));
}
/* Số ngày có khoan dưới nước, dùng làm số ca thuyền khi Excel không ghi số khác. */
const waterDays = (schedule, upto) => schedule.slice(0, upto + 1).filter(row => row.date && drilled(row).some(h => h.water)).length;

/* "Khoan trên cạn 0-60m": { place, upper }. */
function drillSource(source) {
  const s = nfc(source), place = /dưới nước/i.test(s) ? 'water' : /trên cạn/i.test(s) ? 'land' : '';
  const m = /0\s*m?\s*[-–]\s*(\d+)/.exec(s);
  return place && m ? { place, upper: +m[1] } : null;
}
/* Nhóm độ sâu hố (cận trên) theo sheet hợp đồng; không có thì theo định mức 60 m, 100 m. */
function depthClasses(works = []) {
  const uppers = [...new Set(works.map(w => drillSource(w.source)?.upper).filter(Boolean))].sort((a, b) => a - b);
  return uppers.length ? uppers : [60, 100];
}
const classOf = (hole, uppers) => uppers.find(u => hole.totals.sum.meters <= u) ?? null;
const sumOf = (list, get) => Math.round(list.reduce((n, x) => n + get(x), 0) * 1e4) / 1e4;

function scheduleAmount(source, { holes, uppers, boats, total }) {
  const s = nfc(source), drill = drillSource(s);
  if (drill) return sumOf(holes.filter(h => classOf(h, uppers) === drill.upper), h => h.totals.sum[drill.place]);
  return /thuyền/i.test(s) ? boats : /SPT/i.test(s) ? total.spt : /VST/i.test(s) ? total.vst : null;
}

/* ---------- Bảng trong biên bản: cột hiện trên web, chữ nhận ra bảng trong mẫu, số dòng tiêu đề ---------- */
const NT_TABLES = {
  staff: { words: ['HỌ VÀ TÊN'], heads: 1, cols: [{ key: 'name', title: 'Họ và tên', long: true }, { key: 'role', title: 'Chức danh', long: true }, { key: 'note', title: 'Ghi chú', long: true }], numbered: true },
  machines: { label: 'Máy móc, thiết bị', words: ['Loại máy móc'], heads: 1, numbered: true, cols: [{ key: 'name', title: 'Loại máy móc, thiết bị', long: true }, { key: 'unit', title: 'Đơn vị', width: 80 },
    { key: 'qty', title: 'Số lượng', width: 90 }, { key: 'quality', title: 'Chất lượng', width: 100 }, { key: 'check', title: 'Kiểm định', width: 130 }] },
  labStaff: { label: 'Nhân sự phòng thí nghiệm', words: ['Họ và tên', 'Chức danh'], heads: 1, numbered: true, cols: [{ key: 'name', title: 'Họ và tên', long: true }, { key: 'role', title: 'Chức danh', long: true }, { key: 'note', title: 'Ghi chú', width: 120 }] },
  devices: { label: 'Thiết bị thí nghiệm', words: ['Tên thiết bị'], heads: 1, group: true, cols: [{ key: 'no', title: 'TT', width: 56 }, { key: 'name', title: 'Tên thiết bị', long: true }, { key: 'unit', title: 'Đơn vị', width: 80 },
    { key: 'qty', title: 'Số lượng', width: 90 }, { key: 'quality', title: 'Chất lượng', width: 90 }, { key: 'note', title: 'Ghi chú', width: 100 }] },
  points: { label: 'Tọa độ, cao độ', words: ['Ký hiệu hố khoan'], heads: 2, numbered: true, cols: [{ key: 'hole', title: 'Hố khoan', width: 90 }, { key: 'x', title: 'X' }, { key: 'y', title: 'Y' }, { key: 'h', title: 'H', width: 90 }, { key: 'note', title: 'Ghi chú', width: 120 }] },
  items: { label: 'Khối lượng', words: ['Nội dung công việc'], heads: 1, numbered: true, cols: [{ key: 'name', title: 'Nội dung công việc', long: true }, { key: 'unit', title: 'Đơn vị', width: 90 }, { key: 'qty', title: 'Khối lượng', width: 110 }] },
  samples: { label: 'Số mẫu từng hố (dòng tổng cộng tự tính)', words: ['Hố khoan', 'Tổng số mẫu'], heads: 2, numbered: true, total: true, cols: [{ key: 'hole', title: 'Hố khoan', long: true }, { key: 'nd', title: 'Nguyên dạng', width: 110 },
    { key: 'knd', title: 'Không nguyên dạng', width: 130 }, { key: 'total', title: 'Tổng số mẫu', width: 110 }] },
  works: { label: 'Khối lượng (dòng không có đơn vị là tiêu đề nhóm)', words: ['Mô tả công việc'], heads: 2, group: true, merged: true, cols: [{ key: 'no', title: 'STT', width: 64 }, { key: 'name', title: 'Mô tả công việc', long: true },
    { key: 'unit', title: 'Đơn vị', width: 100 }, { key: 'contract', title: 'Hợp đồng', width: 90 }, { key: 'done', title: 'Thực hiện', width: 90 }] },
};
NT_TABLES.worksAll = { ...NT_TABLES.works, cols: [...NT_TABLES.works.cols, { key: 'accepted', title: 'Nghiệm thu', width: 90 }] };

/* ---------- Nội dung đề xuất ---------- */
const bigNum = v => isNum(v) ? v.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : cellText(v);
const signed = v => isNum(v) ? (v < 0 ? '-' : v > 0 ? '+' : '') + Math.abs(v).toFixed(2).replace('.', ',') : cellText(v);
const missing = (name, what) => `Excel không có sheet "${name}" nên ${what} đang trống. Cách sửa: thêm sheet "${name}" theo bố cục của lịch mẫu rồi nhập lại, hoặc điền tay trong biên bản này.`;
const director = (list = []) => list.find(p => /^giám đốc/i.test(nfc(p.role)))?.name || '';

/* data = { schedule, sheets, info }: info là thông tin chung đầy đủ (mẫu + phần đã sửa). */
function ntSuggest(data, ref, head) {
  const { schedule, sheets = {}, info = {} } = data, { teams, machines, lab, points, works } = sheets, upto = ref.i;
  const warnings = head.warnings, warn = t => warnings.push(t);
  const site = 'hiện trường công trình', labName = lab?.name || '';
  const labShort = lab?.code ? `phòng thí nghiệm ${lab.code}` : labName ? labName.charAt(0).toLowerCase() + labName.slice(1) : 'phòng thí nghiệm';
  const rec = (subjects, at, tables, conclusions, more = {}) => ({ ...head, subjects, at, tables, conclusions, ...more });
  if (['PTN', 'BG', 'TN'].includes(ref.kind) && !lab) warn(missing('Phòng TN', 'tên phòng, nhân sự, thiết bị thí nghiệm'));
  const holes = holeList(schedule, upto), { sum: total, doubtful } = holeTotals(schedule, null, upto);
  if (['HT', 'BG', 'KL'].includes(ref.kind) && doubtful.length)
    warn(`Tổng khối lượng tính cả ${doubtText(schedule, doubtful)}, nên có thể sai. Cách sửa: sửa các ngày đó rồi nhập lại Excel.`);

  if (ref.kind === 'NS') {
    if (!teams) warn(missing('Nhân sự', 'danh sách nhân sự (và tên đội trong nhật ký)'));
    if (!machines) warn(missing('Máy móc', 'bảng máy móc, thiết bị'));
    const all = [...new Set(schedule.flatMap(r => drilled(r).map(h => h.bridge)))].filter(b => teams && !teamOf(teams, b));
    if (all.length) warn(`Sheet "Nhân sự" không có đội nào phụ trách ${all.join(', ')}. Cách sửa: ghi thêm vào cột "Cầu phụ trách" của đội khoan cầu đó.`);
    return rec('Kiểm tra nhân sự, thiết bị, máy móc phục vụ khảo sát.', site, [
      ...(teams?.length ? teams : [{ no: '', bridges: '', rows: [] }]).map((t, i) => ({ def: 'staff', title: `1.${i + 1}. ${t.no} thực hiện khoan ${t.bridges}:`, rows: t.rows.map(r => ({ ...r })) })),
      { def: 'machines', title: '', rows: (machines || []).map(r => ({ ...r })) }],
    'nhân sự, thiết bị, máy móc phục vụ khảo sát đạt yêu cầu.');
  }
  if (ref.kind === 'PTN') {
    if (lab && !lab.cert) warn('Sheet "Phòng TN" chưa có giấy chứng nhận. Cách sửa: điền dòng "Giấy chứng nhận" trong sheet đó.');
    return rec(labName ? labName + '.' : '', labShort, [
      { def: 'labStaff', title: '', rows: (lab?.staff || []).map(({ name, role, note }) => ({ name, role, note })) },
      { def: 'devices', title: '', rows: (lab?.devices || []).map(r => ({ ...r })) }],
    'Nhân lực và thiết bị phục vụ thí nghiệm trong phòng đạt yêu cầu.', { cert: lab?.cert || '', tests: labShort });
  }
  if (ref.kind === 'TD') {
    if (!points) warn(missing('Tọa độ', 'bảng tọa độ, cao độ'));
    else {
      const keyOfPoint = p => `${p.hole}-CS${/\d+/.exec(p.bridge)?.[0] || ''}`, have = new Set(points.map(keyOfPoint));
      const drilledAll = holeList(schedule, schedule.length - 1), known = new Set(drilledAll.map(h => h.key));
      const no = drilledAll.filter(h => !have.has(h.key)), extra = points.filter(p => !known.has(keyOfPoint(p)));
      if (no.length) warn(`Sheet "Tọa độ" thiếu hố ${no.map(h => h.label).join(', ')}. Cách sửa: thêm dòng tọa độ của hố đó.`);
      if (extra.length) warn(`Sheet "Tọa độ" có hố ${extra.map(p => `${p.hole} (${p.bridge})`).join(', ')} nhưng lịch không khoan hố này. Cách sửa: kiểm tra lại tên hố hoặc lịch khoan.`);
    }
    return rec('Tọa độ, cao độ các hố khoan địa chất.', site,
      [{ def: 'points', title: '', rows: (points || []).map(p => ({ hole: p.hole, x: bigNum(p.x), y: bigNum(p.y), h: signed(p.h), note: p.bridge })) }], '');
  }

  const kinds = allSampleKinds(schedule, upto);
  const sampleItems = [{ name: 'Số mẫu đất lấy ngoài hiện trường', unit: 'Mẫu', qty: String(total.samples) },
    { name: '- Mẫu nguyên dạng', unit: 'Mẫu', qty: String(kinds.nd), sub: true }, { name: '- Mẫu không nguyên dạng', unit: 'Mẫu', qty: String(kinds.knd), sub: true }];
  if (['HT', 'BG'].includes(ref.kind) && kinds.nd + kinds.knd !== total.samples)
    warn(`Mẫu nguyên dạng + không nguyên dạng (${kinds.nd} + ${kinds.knd} = ${kinds.nd + kinds.knd}) khác tổng ${total.samples} mẫu. Cách sửa: xem mục số mẫu của từng hố trong danh sách này.`);
  const uppers = depthClasses(works), late = holes.filter(h => h.totals.sum.meters && classOf(h, uppers) === null);
  if (['HT', 'KL'].includes(ref.kind) && late.length)
    warn(`Hố ${late.map(h => h.label).join(', ')} sâu hơn ${uppers.at(-1)} m, chưa thuộc nhóm độ sâu nào nên chưa có trong bảng. Cách sửa: thêm nhóm độ sâu này vào sheet "Khối lượng HĐ".`);
  const boatRow = works?.find(w => /thuyền/i.test(nfc(w.source || w.name))), boats = boatRow?.done ?? waterDays(schedule, upto);

  if (ref.kind === 'HT') {
    const items = [];
    for (const [place, label] of [['land', 'trên cạn'], ['water', 'dưới nước']]) {
      if (!total[place]) continue;
      items.push({ name: `Khoan xoay bơm rửa để lấy mẫu ở ${label}. Cấp đất đá I-III`, unit: 'Mét', qty: fmtNum(total[place], '') });
      for (const u of uppers) {
        const part = holes.filter(h => classOf(h, uppers) === u && h.totals.sum[place]);
        if (!part.length) continue;
        const nums = [...new Set(part.map(h => bridgeNums(h.bridge)[0]))].join(', ');
        items.push({ name: `- Độ sâu hố khoan từ 0m đến ${u}m (Cầu số ${nums})`, unit: 'Mét', qty: fmtNum(sumOf(part, h => h.totals.sum[place]), ''), sub: true });
      }
    }
    items.push(...sampleItems, { name: 'Thí nghiệm xuyên tiêu chuẩn SPT.', unit: 'Lần', qty: String(total.spt) });
    if (total.vst) items.push({ name: 'Thí nghiệm cắt quay bằng máy, cắt cánh VST', unit: 'Lần', qty: String(total.vst) });
    if (total.water) items.push({ name: 'Thuê thuyền 5T phục vụ khoan dưới nước', unit: 'Ca', qty: fmtNum(boats, '') });
    return rec('Hoàn thành công tác khảo sát địa chất ngoài hiện trường.', site, [{ def: 'items', title: '', rows: items }],
      'Chấp thuận nghiệm thu thành phần công tác khảo sát địa chất ngoài hiện trường.');
  }
  if (ref.kind === 'BG') {
    const chief = lab?.staff.find(p => /trưởng phòng/i.test(nfc(p.role)));
    if (lab && !chief) warn('Sheet "Phòng TN" không có người chức danh "Trưởng phòng" để ký bàn giao. Cách sửa: thêm người đó, hoặc điền tay trong biên bản này.');
    else if (chief && !chief.title) warn(`Chưa rõ danh xưng (Ông/Bà) của ${chief.name}. Cách sửa: điền cột "Danh xưng" trong sheet "Phòng TN".`);
    const bridges = [...new Set(holes.map(h => h.bridge))];
    return rec(`Các mẫu đất lấy từ các hố khoan tất cả các cầu (${bridges.join(', ')}).`, labName, [{ def: 'items', title: '', rows: sampleItems },
      { def: 'samples', title: '', rows: holes.map(h => { const k = sampleKinds(h.totals);
        return { hole: h.label.replace(/^(mố|trụ)\s+/i, ''), nd: String(k.nd), knd: String(k.knd), total: String(h.totals.sum.samples) }; }) }],
    'Các bên thống nhất xác nhận số lượng mẫu như trên.', { labName, labWho: chief ? `${chief.title || 'Ông/Bà'}: ${chief.name}` : '', labRole: chief?.role || '' });
  }

  // Hai biên bản theo hợp đồng: TN chỉ lấy phần thí nghiệm trong phòng, KL lấy cả bảng kèm cột nghiệm thu.
  if (!works) warn(missing('Khối lượng HĐ', 'bảng khối lượng theo hợp đồng'));
  const isHead = w => !w.unit && w.contract === null && w.done === null && !w.source;
  const noDone = [], noContract = [];
  const amount = w => {
    const auto = w.source ? scheduleAmount(w.source, { holes, uppers, boats, total }) : null;
    if (w.source && auto === null) warn(`Sheet "Khối lượng HĐ", mục ${w.no}: không hiểu "${w.source}" ở cột "Lấy từ lịch". Cách sửa: ghi "Khoan trên cạn 0-60m", "Khoan dưới nước 0-60m", "Thuyền", "SPT" hoặc "VST".`);
    if (auto !== null && w.done !== null && Math.abs(auto - w.done) > 0.001)
      warn(`Sheet "Khối lượng HĐ", mục ${w.no}: cột "Thực hiện" ghi ${fmtNum(w.done, '')} nhưng cộng từ lịch được ${fmtNum(auto, '')}; biên bản đang lấy số ghi trong sheet. Cách sửa: xoá ô "Thực hiện" để lấy theo lịch, hoặc sửa lịch.`);
    const done = w.done ?? auto;
    if (done === null) noDone.push(w.no);
    if (w.contract === null) noContract.push(w.no);
    return { ...w, done };
  };
  const show = n => n === null ? '' : fmtDepth(n);
  const line = w => isHead(w) ? { no: w.no, name: w.name, unit: '', contract: '', done: '' }
    : (({ no, name, unit, contract, done }) => ({ no, name, unit, contract: show(contract), done: show(done), min: contract === null || done === null ? '' : show(Math.min(contract, done)) }))(amount(w));
  const reportGaps = () => {
    if (noDone.length) warn(`Sheet "Khối lượng HĐ", mục ${noDone.join(', ')}: chưa có khối lượng thực hiện. Cách sửa: nhập cột "Thực hiện" (số chỉ tiêu thí nghiệm không suy được từ số mẫu).`);
    if (noContract.length) warn(`Sheet "Khối lượng HĐ", mục ${noContract.join(', ')}: chưa có khối lượng hợp đồng. Cách sửa: nhập cột "Theo hợp đồng".`);
  };
  if (ref.kind === 'TN') {
    const at = (works || []).findIndex(w => isHead(w) && /trong phòng/i.test(nfc(w.name)));
    if (works && at < 0) warn('Sheet "Khối lượng HĐ" không có dòng nhóm "Thí nghiệm … trong phòng thí nghiệm". Cách sửa: thêm dòng nhóm đó trước các chỉ tiêu trong phòng (chỉ ghi STT và mô tả).');
    let major = 0, minor = 0;
    const rows = (at < 0 ? [] : works.slice(at + 1)).map(w => {
      const { min, ...r } = line(w);
      if (isHead(w)) { major++; minor = 0; return { ...r, no: String(major) }; }
      return { ...r, no: `${major || (major = 1)}.${++minor}` };
    });
    reportGaps();
    return rec('Hoàn thành công tác thí nghiệm trong phòng.', labName, [{ def: 'works', title: '', rows }], 'Chấp thuận nghiệm thu hoàn thành công tác thí nghiệm trong phòng.');
  }
  const rows = (works || []).map(w => { const { min = '', ...r } = line(w); return { ...r, accepted: min }; });
  reportGaps();
  if (works) for (const [place, label] of [['land', 'trên cạn'], ['water', 'dưới nước']]) {
    const inTable = sumOf(works.filter(w => drillSource(w.source)?.place === place), w => scheduleAmount(w.source, { holes, uppers, boats, total }) || 0);
    if (Math.abs(inTable - total[place]) > 0.001) warn(`Lịch khoan ${label} ${fmtNum(total[place], '')} m nhưng các mục "Khoan ${label}" trong sheet "Khối lượng HĐ" chỉ nhận ${fmtNum(inTable, '')} m. Cách sửa: thêm mục khoan ${label} cho nhóm độ sâu còn thiếu.`);
  }
  for (const l of recordLines(schedule[ref.i]).filter(l => isAccept(l) && /địa hình/i.test(l)))
    warn(`${cap(contentCell(schedule[ref.i]))}, ${rowPlace(schedule[ref.i])}: ghi "${l}" trong hồ sơ địa chất. Cách sửa: đổi "địa hình" thành "địa chất".`);
  return rec('Hoàn thành công tác khảo sát địa chất.', info.investor || '', [{ def: 'worksAll', title: '', rows }],
    `Chấp thuận nghiệm thu hoàn thành khối lượng công tác khoan và thí nghiệm khảo sát địa chất do ${info.surveyCompany || 'nhà thầu khảo sát'} thực hiện.`);
}

/* Lịch có nghiệm thu hoàn thành mà thiếu dòng tạo biên bản chung nào thì nhắc; không tự đặt ngày. */
const NT_HINTS = {
  NS: 'Kiểm tra, nghiệm thu nhân sự, thiết bị, máy móc phục vụ khảo sát', PTN: 'Kiểm tra phòng thí nghiệm …', TD: 'Xác định tọa độ, cao độ các hố khoan',
  HT: 'Biên bản: Nghiệm thu hoàn thành công tác khảo sát địa chất ngoài hiện trường', BG: 'Nhận bàn giao mẫu tại phòng thí nghiệm',
  TN: 'Nghiệm thu hoàn thành công tác thí nghiệm trong phòng',
};
function ntReminders(refs) {
  const have = new Set(refs.map(r => r.kind));
  if (!have.has('KL')) return [];
  return Object.keys(NT_HINTS).filter(k => !have.has(k)).map(k => ({ where: 'Lịch · biên bản chung',
    text: `Chưa có biên bản "${NT_KINDS[k].name}". Cách sửa: ở ngày làm việc đó, thêm dòng "- ${NT_HINTS[k]}" vào cột nội dung và đánh dấu N.THU (dòng bắt đầu bằng "Biên bản:" không ghi vào nhật ký).` }));
}

/* ---------- Thế vào mẫu ---------- */
/* Dòng khuôn trong mẫu, sau tiêu đề: [nhóm] dòng thường [tổng]. */
function fillNtTable(table, def, rows) {
  const trs = kids(table, 'tr'), protos = trs.slice(def.heads);
  const group = def.group && need(protos[0], 'dòng nhóm').cloneNode(true);
  const item = need(protos[def.group ? 1 : 0], 'dòng mẫu của bảng').cloneNode(true);
  const sum = def.total && need(protos.at(-1), 'dòng tổng cộng').cloneNode(true);
  protos.forEach(tr => table.removeChild(tr));
  const put = (proto, values) => {
    const tr = proto.cloneNode(true);
    kids(tr, 'tc').forEach((tc, i) => fillCell(tc, values[i] ?? ''));
    if (proto === group) keepRow(tr);          // tên nhóm không nằm lẻ cuối trang
    table.appendChild(tr);
  };
  const nos = itemNos(rows);
  for (const [i, r] of (rows.length ? rows : [{}]).entries()) {
    const values = def.cols.map(c => r[c.key] ?? '');
    if (def.numbered) values.unshift(rows.length ? nos[i] : '');
    const isGroup = group && rows.length && !String(r.unit ?? '').trim() && !String(r.qty ?? r.done ?? '').trim() && !String(r.contract ?? '').trim();
    put(isGroup ? group : item, isGroup && def.merged ? values.slice(0, 2) : values);
  }
  if (sum) put(sum, ['Tổng cộng', ...['nd', 'knd', 'total'].map(k => rows.length ? fmtNum(sumOf(rows, r => parseNum(String(r[k] ?? '')) || 0), '') : '')]);
}

const keepRow = tr => kids(tr, 'tc').forEach(tc => kids(tc, 'p').forEach(keepNext));

function fillNtXml(doc, rec) {
  const kind = NT_KINDS[rec.kind], body = keepBlock(doc, 'NT', kind.title);
  const ps = kids(body, 'p');
  const find = (re, what) => need(ps.find(p => re.test(textOf(p)) && hlRuns(p).length), what);
  for (const [p, iso] of [[find(/ngày.*tháng/, 'ngày lập biên bản'), rec.date], [find(/Bắt đầu/, 'Bắt đầu'), rec.start], [find(/Kết thúc/, 'Kết thúc'), rec.end]]) {
    fillPara(p, longDate(iso));
    fixYear(p, iso);
  }
  const num = ps.find(p => textOf(p).includes('BIÊN BẢN SỐ'));
  if (num && rec.number) setNumber(num, rec.number.trim());
  const head = need(ps.find(p => /^\s*I\. Đối tượng/.test(textOf(p))), 'Đối tượng');
  if (hlRuns(head).length) fillPara(head, lines(rec.subjects).join(' '));
  else fillBlock([need(head.nextElementSibling, 'dòng đối tượng')], lines(rec.subjects).map(s => '- ' + s));
  fillPara(find(/^\s*- Tại /, 'địa điểm'), rec.at.trim().replace(/\.+$/, ''));
  const result = ps.find(p => /^\s*V\. Kết luận/.test(textOf(p)));
  if (result) fillPara(result, rec.conclusions.trim());
  if (rec.kind === 'PTN') {
    fillPara(find(/Giấy chứng nhận/, 'giấy chứng nhận'), rec.cert.trim());
    fillPara(find(/Danh mục chỉ tiêu/, 'danh mục chỉ tiêu'), rec.tests.trim().replace(/\.+$/, ''));
  }
  const tables = kids(body, 'tbl');
  const tableOf = def => need(tables.find(t => def.words.every(w => textOf(kids(t, 'tr')[0]).includes(w))), 'bảng "' + def.words[0] + '"');
  const staff = rec.tables.filter(t => t.def === 'staff');
  if (staff.length) {                      // mỗi đội một tiêu đề và một bảng
    const table = tableOf(NT_TABLES.staff), title = need(table.previousElementSibling, 'tên đội');
    for (const t of staff) {
      const p = title.cloneNode(true), copy = table.cloneNode(true);
      body.insertBefore(p, title);
      body.insertBefore(copy, title);
      fillPara(p, t.title);
      fillNtTable(copy, NT_TABLES.staff, t.rows);
    }
    body.removeChild(title);
    body.removeChild(table);
  }
  for (const t of rec.tables) if (t.def !== 'staff') fillNtTable(tableOf(NT_TABLES[t.def]), NT_TABLES[t.def], t.rows);

  const sign = kids(body, 'tbl').pop(), names = kids(kids(sign, 'tr')[0], 'tc').map(tc => kids(tc, 'p').pop());
  if (rec.kind === 'BG') {
    const p = find(/^\s*3\. Phòng thí nghiệm/, 'tên phòng thí nghiệm');
    fillPara(p, rec.labName.trim().replace(/\.+$/, ''));
    const [who, role] = kids(kids(need(p.nextElementSibling, 'người của phòng thí nghiệm'), 'tr')[0], 'tc');
    fillCell(who, rec.labWho);
    fillCell(role, rec.labRole);
    fillPara(names[1], rec.labWho.replace(/^[^:]*:\s*/, ''));
  }
  if (rec.kind === 'KL') {                 // biên bản khối lượng do hai giám đốc ký
    fillPara(names[0], director(rec.info?.surveyors));
    fillPara(names[1], director(rec.info?.supervisors));
  }
  if (rec.kind === 'TD') kids(tableOf(NT_TABLES.points), 'tr').slice(-2).forEach(keepRow);   // chữ ký đứng ngay sau bảng
  keepSignature(body, null);
}
