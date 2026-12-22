/* Giao diện. */
'use strict';

const $ = id => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

/* Bản trên máy gắn với một dự án (build.py ghi ASSETS.project): phiên tự lưu của mỗi dự án để riêng. */
const PROJECT = ASSETS.project || '';
const storeKey = base => PROJECT ? `${base}|${PROJECT}` : base;

/* Hai loại hồ sơ, mỗi loại có mẫu, dữ liệu mẫu và phiên tự lưu riêng. file: đuôi tên file tải xuống. */
const MODES = {
  dh: { key: storeKey('hoso-khaosat-v1'), label: 'địa hình', file: '', sample: ASSETS.sample,
        builtin: { nk: b64(ASSETS.nk), bb: b64(ASSETS.bb) } },
  dc: { key: storeKey('hoso-khaosat-dc-v1'), label: 'địa chất', file: '-dia-chat', sample: ASSETS.dcSample,
        builtin: { nk: b64(ASSETS.dcNk), bb: b64(ASSETS.dcBb), nt: b64(ASSETS.dcBbNt) } },
};
/* Phiên lưu từ trước khi tách theo dự án: chuyển một lần cho dự án đang mở, không chuyển cho dự án sau. */
if (PROJECT) try {
  if (!localStorage.getItem('hoso-khaosat-moved')) {
    for (const base of ['hoso-khaosat-v1', 'hoso-khaosat-dc-v1']) {
      const old = localStorage.getItem(base);
      if (old && !localStorage.getItem(storeKey(base))) localStorage.setItem(storeKey(base), old);
    }
    localStorage.setItem('hoso-khaosat-moved', PROJECT);
  }
} catch { /* không đọc được bộ nhớ trình duyệt */ }
const MODE_KEY = 'hoso-khaosat-mode';
const COMPACT_KEY = 'hoso-khaosat-compact';
let compact = false;                 // bảng lịch dạng gọn
try { compact = localStorage.getItem(COMPACT_KEY) === '1'; } catch { /* mặc định thoáng */ }
let mode = 'dh';
try { if (localStorage.getItem(MODE_KEY) === 'dc') mode = 'dc'; } catch { /* mặc định địa hình */ }
if (ASSETS.only) mode = ASSETS.only;           // dự án chỉ có một loại hồ sơ
const geo = () => mode === 'dc';
const stash = {};                    // việc đang làm của chế độ không hiển thị
let templates = { ...MODES[mode].builtin };
let tplNames = { nk: null, bb: null };

const blank = () => ({ schedule: [], holes: {}, sheets: {}, edits: {}, conflicts: {}, info: {}, convert: true, noHighlight: true, dirty: false, savedAt: null });
let state = blank();
let previous = null;                 // phiên đã tự lưu, chỉ nạp khi người dùng bấm "Tiếp tục"
let tab = 'lich', filter = 'all', selected = null;
let defaults = {};                   // thông tin chung đọc từ mẫu đang dùng

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), use = document.createElementNS(NS, 'use');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

/* Chiều cao phần đang neo, để thanh công cụ và tiêu đề bảng xếp nối tiếp nhau. */
function syncOffsets() {
  const header = document.querySelector('body > header');
  const head = getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
  const bar = document.querySelector('section.page:not([hidden]) .toolbar')?.offsetHeight || 0;
  document.documentElement.style.setProperty('--head', head + 'px');
  document.documentElement.style.setProperty('--bar', bar + 'px');
}

/* ---------- Thông báo ---------- */
let toastTimer = 0;
function toast(text, { error = false, action = null, ms = 3500 } = {}) {
  const box = $('toast');
  box.className = error ? 'error' : '';
  box.replaceChildren(icon(error ? 'alert' : 'check'), el('span', { textContent: text }));
  if (action) box.append(el('button', { textContent: action.label, onclick: () => { box.hidden = true; action.run(); } }));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, error ? 8000 : ms);
}

/* ---------- Lưu trữ ---------- */
function persist() {
  try {
    if (state.schedule.length) {
      state.savedAt = new Date().toISOString();
      localStorage.setItem(MODES[mode].key, JSON.stringify(state));
      previous = null;
    }
  } catch { toast('Trình duyệt không cho tự lưu — hãy bấm "Lưu bản làm việc".', { error: true }); }
}
/* Người dùng sửa dữ liệu (khác với việc chỉ nạp vào). */
function changed() { state.dirty = true; persist(); updateCounts(); }

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function run(fn) {
  try {
    toast('Đang tạo file…', { ms: 60000 });
    await fn();
    const left = issues().length;
    if (fakeInfo().length) toast(`Đã tạo xong nhưng file đang mang thông tin giả (${fakeInfo()[0]}…).`, { error: true, action: { label: 'Sửa', run: () => go('tt') } });
    else if (left) toast(`Đã tạo xong. Còn ${left} mục cần xem lại.`, { ms: 10000, action: { label: 'Xem', run: () => go('soat') } });
    else toast('Đã tạo xong, kiểm tra thư mục Tải xuống.');
  }
  catch (e) { console.error(e); toast('Lỗi: ' + e.message, { error: true }); }
}

/* ---------- Dữ liệu dẫn xuất ---------- */
/* Biên bản được sửa tay lưu theo mã riêng của dòng, nên chèn/xoá/sửa dòng không làm lệch,
   và hai dòng giống hệt nhau vẫn tách riêng. */
const editKey = row => row.id;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ownedBy = (key, id) => key === id || key.startsWith(id + '|');
/* Cấp mã cho dòng chưa có. Bản lưu cũ khoá biên bản sửa tay theo "ngày|nội dung": chuyển sang mã. */
function withIds(data) {
  const old = data.edits || {}, edits = {}, used = new Set();
  const schedule = data.schedule.map(row => {
    const id = row.id && !used.has(row.id) ? row.id : newId();
    used.add(id);
    if (row.id) {
      for (const [k, v] of Object.entries(old)) if (ownedBy(k, row.id)) edits[id + k.slice(row.id.length)] = structuredClone(v);
    } else {
      const edit = old[row.date + '|' + row.content];
      if (edit) edits[id] = structuredClone(edit);
    }
    return { ...row, id };
  });
  // Ghi chú "Excel cũng đổi" gắn theo khoá biên bản, khoá đi theo mã dòng.
  const conflicts = Object.fromEntries(Object.entries(data.conflicts || {}).filter(([k]) => edits[k]));
  return { ...data, schedule, edits, conflicts };
}
/* Ngày lùi so với dòng trên: chỉ nhắc, vì số hồ sơ đánh theo thứ tự dòng. */
function dateWarning(i) {
  const { date } = state.schedule[i];
  const before = state.schedule.slice(0, i).reverse().find(r => r.date);
  return date && before && date < before.date ? 'Sớm hơn dòng trên' : '';
}
const qtyWarning = i => geo() ? geoRowWarning(state.schedule[i]) : qtyMismatch(state.schedule[i]) ? 'Lệch số dòng công việc' : '';
const diaryRows = () => state.schedule.filter(r => r.nk && r.date);
const diaryItems = row => geo() ? geoDayItems(row, state.sheets?.teams) : dayItems(row);
function diaryFill() {
  if (!geo()) return fillDiaryXml;
  const fill = (doc, row) => fillGeoDiaryXml(doc, row, state.sheets?.teams);
  return Object.assign(fill, { kind: 'nk' });
}
/* Nhật ký địa chất có hai giai đoạn: khoan ngoài hiện trường, rồi thí nghiệm trong phòng (nhân lực, thiết bị khác).
   Mặc định lấy từ sheet "Phòng TN" và ngày sau ngày khoan cuối cùng. */
function labDefaults() {
  if (!geo()) return {};
  const lab = state.sheets?.lab, last = state.schedule.filter(r => r.date && drilled(r).length).map(r => r.date).sort().at(-1);
  const next = last ? new Date(Date.parse(last + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) : '';
  return { manpowerLab: lab?.manpower || '', equipmentLab: lab?.equipment || '', labFrom: next };
}
const LAB_FIELDS = ['manpowerLab', 'equipmentLab', 'labFrom'];
function diaryOpt(row) {
  const from = geo() && infoValue('labFrom');
  if (!from || row.date < from) return state;
  const info = { ...state.info };
  for (const [key, own] of [['manpower', 'manpowerLab'], ['equipment', 'equipmentLab']]) if (infoValue(own).trim()) info[key] = infoValue(own);
  return { ...state, info };
}
/* Bản công khai mang tên người, công ty giả: những trường chưa thay mà vẫn sẽ in vào hồ sơ. */
function fakeInfo() {
  if (PROJECT || tplNames.bb || tplNames.nk) return [];
  return ['projectName', 'investor', 'surveyCompany', 'supervisorCompany', 'signSurveyor', 'signSupervisor']
    .filter(k => state.info[k] === undefined && defaults[k]).map(k => defaults[k]);
}
/* Mỗi biên bản: { key, i (dòng lịch), type }. Địa chất có nhiều biên bản trên một ngày. */
const refsOf = data => geo() ? geoRefs(data.schedule)
  : data.schedule.flatMap((row, i) => row.nt && row.date ? [{ key: row.id, i, type: 'NT' }] : []);
const suggestOf = (data, ref) => geo() ? geoSuggest({ ...data, info: { ...defaults, ...data.info } }, ref) : suggestRecord(data.schedule, ref.i, data);
const recordRefs = () => refsOf(state);
const suggest = ref => suggestOf(state, ref);
/* Số biên bản theo thứ tự dòng nghiệm thu, trừ khi người dùng tự gõ số khác. Bản sửa lưu từ trước
   không có cờ numberEdited: '02' khi đó là số mặc định nên cũng thay theo STT. */
function record(ref) {
  const edit = state.edits[ref.key];
  const auto = suggest(ref);
  if (!edit) return auto;
  const own = (edit.numberEdited ?? edit.number !== '02') && String(edit.number).trim();
  // Ngày để trống thì lấy theo ngày của dòng, như số biên bản.
  return {
    ...auto, ...edit, number: own ? edit.number : auto.number, warnings: auto.warnings,
    date: edit.date || auto.date, start: edit.start || auto.start, end: edit.end || auto.end,
  };
}
const weekday = iso => iso ? ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][new Date(iso + 'T00:00:00Z').getUTCDay()] : '';
const dayLabel = iso => iso ? `${weekday(iso)}, ${dmy(iso)}` : 'Chưa chọn ngày';

const diaryNo = row => docNo(state.schedule, state.schedule.indexOf(row), 'nk');

/* list: các bộ [số hồ sơ, ngày, tiền tố tên file]. */
function fileNames(list) {
  const seen = {};
  return list.map(([no, date, prefix]) => {
    const base = `${prefix} ${String(no).trim().replace(/[\\/:*?"<>|]/g, '-')} ${date}`;
    seen[base] = (seen[base] || 0) + 1;
    return `${base}${seen[base] > 1 ? ` (${seen[base]})` : ''}.docx`;
  });
}
const prefixOf = ref => geo() ? 'BB ' + ref.type : 'BBNT';
const folderOf = ref => geo() ? GEO_TYPES[ref.type].folder : 'Biên bản nghiệm thu';

const makeDiary = row => buildDoc(templates.nk, diaryFill(), row, diaryOpt(row));
/* Mẫu, cách thế và dữ liệu của một biên bản: dùng chung cho file lẻ và file gộp. */
async function recordPart(ref) {
  const rec = record(ref);
  if (!geo()) return { template: templates.bb, fill: fillRecordXml, data: rec, opt: state };
  if (ref.type !== 'NT') return { template: templates.bb, fill: GEO_FILL[ref.type], data: rec, opt: state };
  // Biên bản chung mượn bố cục địa hình: thế toàn bộ thông tin chung của địa chất vào.
  const info = { ...await readDefaults(templates), ...state.info };
  if (ref.kind) return { template: templates.nt, fill: fillNtXml, data: { ...rec, kind: ref.kind, info }, opt: { ...state, info } };
  return { template: MODES.dh.builtin.bb, fill: fillGeoNtXml, data: rec, opt: { ...state, info } };
}
async function makeRecord(ref) {
  const { template, fill, data, opt } = await recordPart(ref);
  return buildDoc(template, fill, data, opt);
}

async function addExtras(out, cover, general) {
  const base = await readDefaults(templates);
  out.set(cover, await buildExtra(b64(ASSETS.dcBia), state.info, base));
  out.set(general, await buildExtra(b64(ASSETS.dcTtc), state.info, base));
}
async function mergedRecords() {
  const parts = [];
  for (const ref of recordRefs()) parts.push(await recordPart(ref));
  return buildMergedParts(parts);
}
const mergedDiaries = () => buildMergedParts(diaryRows().map(row => ({ template: templates.nk, fill: diaryFill(), data: row, opt: diaryOpt(row) })));

/* Bốn file theo thứ tự đóng quyển hồ sơ địa chất. */
async function buildParts() {
  const out = new Map(), bytes = async blob => new Uint8Array(await blob.arrayBuffer());
  await addExtras(out, '1. BIA NKKS.docx', '2. THONG TIN CHUNG.docx');
  if (recordRefs().length) out.set('3. BIEN BAN NGHIEM THU.docx', await bytes(await mergedRecords()));
  if (diaryRows().length) out.set('4. NHAT KY KS DIA CHAT.docx', await bytes(await mergedDiaries()));
  return out;
}

async function buildAll() {
  const out = new Map();
  const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
  const nk = diaryRows(), nkNames = fileNames(nk.map(r => [diaryNo(r), r.date, 'NK']));
  for (const [i, row] of nk.entries()) out.set('Nhật ký/' + nkNames[i], await bytes(await makeDiary(row)));
  const refs = recordRefs();
  const names = fileNames(refs.map(ref => { const rec = record(ref); return [rec.number, rec.date, prefixOf(ref)]; }));
  for (const [i, ref] of refs.entries()) out.set(folderOf(ref) + '/' + names[i], await bytes(await makeRecord(ref)));
  if (geo() && out.size) {               // bìa và trang thông tin chung của sổ nhật ký, theo "Thông tin chung"
    await addExtras(out, 'Bìa nhật ký.docx', 'Thông tin chung.docx');
  }
  return out;
}

/* ---------- Giữ bản sửa tay khi nhập lại lịch ---------- */
/* Trộn 3 phía: base = đề xuất từ lịch cũ, mine = bản sửa tay, theirs = đề xuất từ lịch mới.
   Ô không sửa lấy theo lịch mới; ô cả hai cùng đổi thì giữ bản sửa tay và gọi onClash. */
function merge(base, mine, theirs, onClash) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  const all = [base, mine, theirs];
  if (all.every(Array.isArray) && base.length === mine.length && base.length === theirs.length)
    return mine.map((m, i) => merge(base[i], m, theirs[i], onClash));
  if (all.every(v => v && typeof v === 'object' && !Array.isArray(v)))
    return Object.fromEntries(Object.keys(mine).map(k => [k, merge(base[k], mine[k], theirs[k], onClash)]));
  onClash();
  return mine;
}

/* old, next đã có mã dòng. Trả về bản sửa tay theo khoá của lịch mới, chỗ xung đột, số bản mất chỗ. */
function carryEdits(old, next) {
  const oldRefs = refsOf(old), newRefs = refsOf(next), used = new Set();
  const edits = {}, conflicts = {};
  let lost = 0;
  for (const [key, mine] of Object.entries(old.edits)) {
    const was = oldRefs.find(r => r.key === key);
    if (!was) continue;                 // dòng đã bỏ đánh dấu nghiệm thu: bản sửa vốn không dùng
    const oldRow = old.schedule[was.i], row = r => next.schedule[r.i];
    const alike = newRefs.filter(r => !used.has(r.key) && r.type === was.type && r.kind === was.kind && r.hole?.key === was.hole?.key);
    const now = alike.find(r => row(r).date === oldRow.date && row(r).content === oldRow.content)
      || alike.find(r => row(r).date === oldRow.date)
      || alike.find(r => row(r).content === oldRow.content)
      || ((was.hole || was.kind) && alike[0]);   // mỗi hố mỗi loại, mỗi loại biên bản chung chỉ có một
    if (!now) { lost++; continue; }
    used.add(now.key);
    const base = suggestOf(old, was), theirs = suggestOf(next, now);
    const merged = { ...theirs }, clashed = new Set(old.conflicts?.[key] || []);
    for (const field of Object.keys(mine)) {
      if (field === 'warnings') continue;
      merged[field] = merge(base[field], mine[field], theirs[field], () => { if (field !== 'number') clashed.add(field); });
    }
    // Không còn gì khác đề xuất mới thì thôi giữ.
    if (Object.keys(merged).every(f => f === 'warnings' || f === 'numberEdited' || same(merged[f], theirs[f]))) continue;
    edits[now.key] = merged;
    if (clashed.size) conflicts[now.key] = [...clashed];
  }
  return { edits, conflicts, lost };
}

const FIELD_NAMES = {
  date: 'ngày lập', start: 'ngày bắt đầu', end: 'ngày kết thúc', subjects: 'đối tượng kiểm tra', group: 'tên nhóm',
  items: 'bảng khối lượng', conclusions: 'kết luận', hangMuc: 'hạng mục', samples: 'bảng mẫu', layers: 'bảng lấp',
  holeLabel: 'hố khoan', time: 'giờ lấp', fillDate: 'ngày lấp', at: 'địa điểm', tables: 'các bảng', cert: 'giấy chứng nhận', tests: 'danh mục chỉ tiêu',
  labName: 'phòng thí nghiệm', labWho: 'người của phòng thí nghiệm', labRole: 'chức vụ người của phòng thí nghiệm',
};
const conflictText = fields =>
  `Excel mới cũng đổi ${fields.map(f => FIELD_NAMES[f] || f).join(', ')}; đang giữ bản bạn sửa tay.`;

/* ---------- Cần xem lại ---------- */
/* Mọi chỗ nghi vấn, gom một nơi: { where, text, row (dòng lịch) | key (biên bản) }. */
function issues() {
  const out = [];
  state.schedule.forEach((row, i) => {
    const where = `Lịch · dòng ${i + 1} · ${row.date ? dmy(row.date) : 'chưa có ngày'}${row.src?.row ? ' · Excel dòng ' + row.src.row : ''}`;
    const texts = [dateWarning(i), ...(geo() ? geoRowProblems(row).map(p => p.text) : [qtyWarning(i)])];
    if (!row.date && (row.nk || row.nt)) texts.push('Chưa có ngày nên dòng này không được xuất');
    // Có dòng "Nghiệm thu …" mà chưa đánh dấu N.THU: không tạo biên bản.
    const accept = lines(row.content).filter(isAccept);
    if (row.date && !row.nt && accept.length) {
      const cell = row.src?.row && row.src.nt ? `ô ${row.src.nt}${row.src.row}` : 'cột N.THU';
      texts.push(`Nội dung có ${accept.length} dòng "Nghiệm thu …" (${accept[0].slice(0, 60)}${accept[0].length > 60 ? '…' : ''}) nhưng ${cell} `
        + `chưa đánh dấu nên không tạo biên bản. Cách sửa: ghi "x" vào ${cell}; nếu chưa nghiệm thu ngày này thì bỏ các dòng đó.`);
    }
    texts.filter(Boolean).forEach(text => out.push({ where, text, row: i }));
  });
  if (fakeInfo().length) out.unshift({ where: 'Thông tin chung', tab: 'tt', text: `Bản công khai này dùng mẫu giả: ${fakeInfo().join('; ')} vẫn sẽ in vào hồ sơ. `
    + 'Cách sửa: nhập thông tin thật ở tab "Thông tin chung", hoặc mở bằng Mo-web.bat để dùng mẫu của dự án.' });
  if (geo()) {
    const refs = recordRefs();
    for (const p of [...geoHoleProblems(state.schedule, refs), ...ntReminders(refs)]) out.push({ ...p, tab: 'lich' });
    const words = plainWordNotes(state.schedule, state.holes || {});
    if (words.length) out.push({ where: 'Chữ viết tắt', tab: 'bb', text: `Hồ sơ xuất đã viết đủ: ${words.join('; ')}. Kiểm tra lại nếu nghĩa khác; lịch và Excel giữ nguyên.` });
    if (diaryRows().some(r => infoValue('labFrom') && r.date >= infoValue('labFrom')) && !infoValue('manpowerLab').trim())
      out.push({ where: 'Thông tin chung', tab: 'tt', text: `Nhật ký từ ${dmy(infoValue('labFrom'))} (sau ngày khoan cuối) vẫn ghi nhân lực, thiết bị của đội khoan. Cách sửa: điền phần "giai đoạn trong phòng" ở Thông tin chung, hoặc trong sheet "Phòng TN".` });
    const keys = new Set(refs.map(r => r.key)), lost = Object.keys(state.edits).filter(k => /\|NT$/.test(k) && !keys.has(k)).length;
    if (lost) out.push({ where: 'Biên bản chung', tab: 'bb', text: `${lost} biên bản chung sửa tay theo bố cục cũ không dùng được cho bố cục mới. Cách sửa: kiểm tra và sửa lại trong biên bản tương ứng.` });
  }
  for (const ref of recordRefs()) {
    const rec = record(ref);
    const where = `Biên bản ${rec.number}/${ref.type} · ${dmy(state.schedule[ref.i].date)}${ref.hole ? ' · ' + ref.hole.label : ref.kind ? ' · ' + NT_KINDS[ref.kind].name : ''}`;
    const texts = [...rec.warnings];
    if (state.conflicts[ref.key]) texts.push(conflictText(state.conflicts[ref.key]));
    if (ref.type === 'NTLLK' && !String(rec.time ?? '').trim()) texts.push('Chưa nhập giờ lấp hố (file sẽ in dấu chấm). Cách sửa: nhập giờ trong biên bản này, hoặc để trống nếu sẽ ghi tay.');
    texts.forEach(text => out.push({ where, text, key: ref.key }));
  }
  const { unmatched } = geo() ? peopleChanges(state.info, defaults) : { unmatched: 0 };
  if (unmatched) out.push({ where: 'Thông tin chung', tab: 'tt',
    text: `${unmatched} người thêm hoặc bớt chưa đưa được vào file "Thông tin chung.docx" (biên bản vẫn đúng); sửa tay file đó.` });
  return out;
}

function showRow(i) {
  resetFilter();
  go('lich');
  const tr = document.querySelector(`#rows tr[data-i="${i}"]`);
  tr.scrollIntoView({ block: 'center' });
  tr.querySelector('textarea').focus({ preventScroll: true });
}

function openIssue(issue) {
  if (issue.tab) return go(issue.tab);
  if (!issue.key) return showRow(issue.row);
  selected = issue.key;
  go('bb');
  document.querySelector('#recordList .item.on')?.scrollIntoView({ block: 'nearest' });
}

function renderIssues() {
  const list = issues();
  $('soatNone').hidden = !!list.length;
  $('soatList').hidden = !list.length;
  $('soatList').replaceChildren(...list.map(issue => el('button', { className: 'issue', onclick: () => openIssue(issue) },
    icon('alert'), el('span', {}, el('b', { textContent: issue.where }), ...issueText(issue.text)))));
}
/* "Sai gì. Cách sửa: …" -> hai dòng, phần cách sửa in đậm hơn để dễ thấy. */
function issueText(text) {
  const at = text.indexOf('Cách sửa:');
  if (at < 0) return [el('span', { textContent: text })];
  return [el('span', { textContent: text.slice(0, at).trim() }), el('span', { className: 'fix', textContent: text.slice(at).trim() })];
}

async function exportExcel() {
  try {
    const dated = state.schedule.filter(r => r.date);
    if (!dated.length) throw new Error('Chưa có dòng nào có ngày');
    const blob = scheduleWorkbook(state.schedule, geo() ? state.holes : {}, geo() ? state.sheets : {});
    // Đọc lại chính file vừa tạo: nếu nhập lại mà ngày khác đi thì phải báo.
    const back = scheduleFromSheet(await readXlsx(await blob.arrayBuffer()));
    const wrong = dated.filter((r, i) => back[i]?.date !== r.date).length;
    download(blob, `lich-khao-sat${MODES[mode].file}.xlsx`);
    const notes = [`Đã xuất ${dated.length} dòng ra Excel. Chỗ sửa trong biên bản không ghi vào file này.`];
    if (dated.length < state.schedule.length) notes.push(`${state.schedule.length - dated.length} dòng chưa có ngày không được ghi.`);
    if (wrong) notes.push(`${wrong} dòng sẽ bị hiểu khác ngày khi nhập lại (lịch xếp lộn qua năm).`);
    toast(notes.join(' '), { ms: 10000, error: !!wrong });
  } catch (err) { console.error(err); toast('Không xuất được Excel: ' + err.message, { error: true }); }
}

const exporters = {
  excel: exportExcel,
  all: () => run(async () => {
    const files = await buildAll();
    if (!files.size) throw new Error('Chưa có ngày nào đánh dấu Nhật ký hoặc Nghiệm thu');
    download(zip(files), `ho-so-khao-sat${MODES[mode].file}.zip`);
  }),
  parts: () => run(async () => {
    if (!recordRefs().length && !diaryRows().length) throw new Error('Chưa có ngày nào đánh dấu Nhật ký hoặc Nghiệm thu');
    download(zip(await buildParts()), 'ho-so-4-phan-dia-chat.zip');
  }),
  mergedBb: () => run(async () => {
    if (!recordRefs().length) throw new Error('Chưa có ngày nào đánh dấu Nghiệm thu');
    download(await mergedRecords(), `Bien ban khao sat${MODES[mode].file}.docx`);
  }),
  merged: () => run(async () => {
    if (!diaryRows().length) throw new Error('Chưa có ngày nào đánh dấu Nhật ký');
    download(await mergedDiaries(), `Nhat ky khao sat${MODES[mode].file}.docx`);
  }),
};

/* ---------- Khung chung ---------- */
function updateCounts() {
  const nk = diaryRows().length, bb = recordRefs().length;
  $('nLich').textContent = state.schedule.length;
  $('nBb').textContent = bb;
  $('nNk').textContent = nk;
  const left = state.schedule.length ? issues().length : 0;
  $('nSoat').textContent = left;
  $('nSoat').classList.toggle('warn', left > 0);
  $('goSoat').hidden = !left;
  $('goSoat').replaceChildren(icon('alert'), `${left} mục cần xem lại`);
  $('allInfo').textContent = geo()
    ? `${nk} nhật ký và ${bb} biên bản, chia thư mục theo loại; kèm bìa và trang thông tin chung của sổ nhật ký (đổi theo tab Thông tin chung).`
    : `${nk} nhật ký và ${bb} biên bản nghiệm thu, chia sẵn thành hai thư mục.`;
  const dates = state.schedule.map(r => r.date).filter(Boolean).sort();
  $('summary').textContent = (PROJECT ? PROJECT + ' · ' : '') + (dates.length
    ? `${state.schedule.length} ngày công việc · ${dmy(dates[0])} → ${dmy(dates[dates.length - 1])}`
    : `Khảo sát ${MODES[mode].label} · nhật ký và biên bản từ lịch công việc`);
}

function show() {
  const has = state.schedule.length > 0;
  $('empty').hidden = has;
  $('tabs').hidden = !has;
  $('actions').hidden = !has;              // màn hình trống đã có sẵn các nút này
  $$('section.page').forEach(s => { s.hidden = !has || s.id !== tab; });
  $$('.tab').forEach(t => {
    t.classList.toggle('on', t.dataset.tab === tab);
    if (t.dataset.tab === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  $('noHl').checked = state.noHighlight;
  $('convert').checked = state.convert;
  $('convert').closest('label').hidden = geo();
  $('partsCard').hidden = !geo();
  $('mode').hidden = !!ASSETS.only;
  $$('#mode button').forEach(b => {
    b.classList.toggle('on', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  });
  $('schedHint').textContent = geo()
    ? 'Mỗi công việc một dòng, bắt đầu bằng “-”. Khối lượng ghi mỗi chỉ tiêu một dòng: Số mét khoan: 30m · Số mẫu đất: 15 mẫu · Thí nghiệm VST: 7 lần · Thí nghiệm SPT: 8 lần.'
    : 'Mỗi công việc một dòng, bắt đầu bằng “-”. Khối lượng ghi kèm đơn vị, cùng thứ tự với công việc (ví dụ 30 điểm, 7,5 km).';
  updateCounts();
  syncOffsets();
  if (!has) {
    const when = previous?.savedAt ? `, lưu lúc ${new Date(previous.savedAt).toLocaleString('vi-VN')}` : '';
    $('restore').hidden = !previous;
    if (previous) $('restore').replaceChildren(icon('reset'), `Tiếp tục phiên trước (${previous.schedule.length} dòng${when})`);
    return;
  }
  if (tab === 'tt') renderInfo();
  if (tab === 'lich') renderSchedule();
  if (tab === 'bb') renderRecords();
  if (tab === 'nk') renderDiaries();
  if (tab === 'th') renderSummary();
  if (tab === 'soat') renderIssues();
}

function go(name) { tab = name; show(); window.scrollTo(0, 0); }

function savedSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(MODES[mode].key));
    if (saved?.schedule?.length && !dataError(saved)) return saved;
  } catch { /* không đọc được bộ nhớ trình duyệt */ }
  return null;
}

/* Chuyển giữa địa hình và địa chất; việc đang làm của mỗi bên được giữ trong lần mở trang. */
function setMode(next) {
  if (next === mode) return;
  stash[mode] = { state, previous, templates, tplNames, defaults, selected };
  mode = next;
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* bỏ qua */ }
  ({ state, previous, templates, tplNames, defaults, selected } = stash[mode] || {
    state: { ...blank(), noHighlight: state.noHighlight }, previous: savedSession(),
    templates: { ...MODES[mode].builtin }, tplNames: { nk: null, bb: null }, defaults: {}, selected: null,
  });
  tab = 'lich';
  resetFilter();
  $('toast').hidden = true;           // nút "Hoàn tác" cũ thuộc về loại hồ sơ kia
  paintTemplates();
  show();
  window.scrollTo(0, 0);
  loadDefaults();
}

function resetFilter() {
  filter = 'all';
  $('search').value = '';
  markFilter();
}
function markFilter() {
  $$('#filter button').forEach(b => {
    b.classList.toggle('on', b.dataset.f === filter);
    b.setAttribute('aria-pressed', String(b.dataset.f === filter));
  });
}

/* ---------- Thông tin chung ---------- */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const baseInfo = key => (LAB_FIELDS.includes(key) ? labDefaults()[key] : defaults[key]) ?? '';
const infoValue = key => state.info[key] ?? baseInfo(key);

/* Chỉ lưu những gì khác mẫu. */
function setInfo(key, value) {
  if (same(value, baseInfo(key))) delete state.info[key];
  else state.info[key] = value;
  changed();
}

async function loadDefaults() {
  const at = mode;
  let found = {};
  try { found = await readDefaults(templates); }
  catch (err) { console.error(err); toast('Không đọc được thông tin trong mẫu: ' + err.message, { error: true }); }
  if (at !== mode) return;           // đã chuyển loại hồ sơ trong lúc đọc
  defaults = found;
  if (state.schedule.length) updateCounts();
  if (state.schedule.length && tab === 'tt') renderInfo();
}

function renderInfo() {
  const boxes = {};
  const mark = key => boxes[key]?.classList.toggle('edited', state.info[key] !== undefined);
  const field = (key, label, { long = false, list = '', type = 'text' } = {}) => {
    const node = el(long ? 'textarea' : 'input', long ? { rows: 1 } : { type });
    node.value = infoValue(key);
    if (list) node.setAttribute('list', list);
    boxes[key] = node;
    mark(key);
    node.oninput = () => { setInfo(key, node.value); mark(key); };
    return el('label', {}, label, node);
  };

  const people = (key, signKey, listId) => {
    const box = el('div', { className: 'members' });
    const options = el('datalist', { id: listId });
    const copy = () => structuredClone(infoValue(key) || []);
    const paintOptions = () => options.replaceChildren(...copy().map(p => el('option', { value: p.name })));
    const commit = list => {
      setInfo(key, list);
      box.classList.toggle('edited-list', state.info[key] !== undefined);
      paintOptions();
    };
    const draw = () => {
      box.classList.toggle('edited-list', state.info[key] !== undefined);
      box.replaceChildren(...copy().map((person, i) => {
        const edit = (prop, value) => {
          const list = copy(), old = list[i].name;
          list[i][prop] = value;
          commit(list);
          if (prop === 'name' && old && infoValue(signKey) === old) {   // người ký đổi tên theo
            setInfo(signKey, value);
            boxes[signKey].value = value;
            mark(signKey);
          }
        };
        const title = el('select', { onchange: e => edit('title', e.target.value) },
          el('option', { textContent: 'Ông' }), el('option', { textContent: 'Bà' }));
        title.value = person.title;
        title.setAttribute('aria-label', 'Danh xưng');
        const text = (prop, hint) => {
          const node = el('input', { type: 'text', value: person[prop], placeholder: hint, oninput: e => edit(prop, e.target.value) });
          node.setAttribute('aria-label', hint);
          return node;
        };
        return el('div', { className: 'member' }, title, text('name', 'Họ và tên'), text('role', 'Chức vụ'),
          el('button', { className: 'btn ghost danger icon', title: 'Xoá người này', onclick: () => {
            const list = copy();
            list.splice(i, 1);
            commit(list);
            draw();
          } }, icon('close')));
      }), el('button', { className: 'btn', onclick: () => {
        commit([...copy(), { title: 'Ông', name: '', role: '' }]);
        draw();
      } }, icon('plus'), 'Thêm người'), options);
      paintOptions();
    };
    draw();
    return box;
  };

  const card = (title, ...children) => el('div', { className: 'card' }, el('h2', { textContent: title }), ...children);
  const cols = (...children) => el('div', { className: 'cols' }, ...children);
  const wide = { long: true };

  $('infoForm').replaceChildren(
    card('Công trình',
      field('projectName', 'Tên công trình / dự án', wide),
      field('location', 'Địa điểm xây dựng', wide),
      cols(field('phase', 'Bước thiết kế'), field('place', 'Nơi lập biên bản'))),
    card('Hợp đồng',
      cols(field('contractNo', 'Số hợp đồng'), field('contractDate', 'Ngày ký')),
      field('investor', 'Bên giao (chủ đầu tư / ban quản lý)', wide),
      field('contractor', 'Bên nhận (nhà thầu / liên danh)', wide),
      field('contractAbout', 'Về việc', wide)),
    card('Nhà thầu giám sát khảo sát',
      field('supervisorCompany', 'Tên công ty', wide),
      people('supervisors', 'signSupervisor', 'dsGiamSat'),
      field('signSupervisor', 'Người ký phía giám sát', { list: 'dsGiamSat' })),
    card('Nhà thầu khảo sát',
      field('surveyCompany', 'Tên công ty', wide),
      people('surveyors', 'signSurveyor', 'dsKhaoSat'),
      field('signSurveyor', 'Người ký phía khảo sát', { list: 'dsKhaoSat' })),
    card('Nội dung cố định trong nhật ký',
      field('manpower', geo() ? 'Nhân lực (giai đoạn khoan)' : 'Nhân lực', wide),
      field('equipment', geo() ? 'Thiết bị (giai đoạn khoan)' : 'Thiết bị', wide),
      ...(geo() ? [field('labFrom', 'Giai đoạn trong phòng bắt đầu từ ngày', { type: 'date' }),
        field('manpowerLab', 'Nhân lực (giai đoạn trong phòng)', wide), field('equipmentLab', 'Thiết bị (giai đoạn trong phòng)', wide)] : []),
      cols(field('weather', 'Thời tiết'), field('remark', 'Nhận xét')),
      cols(field('issues', 'Vấn đề vướng mắc'), field('solution', 'Biện pháp xử lý'))));
}

/* ---------- Lịch công việc ---------- */
function renderSchedule() {
  const q = $('search').value.trim().toLowerCase();
  const rows = state.schedule.map((row, i) => [row, i]).filter(([row]) =>
    (filter === 'all' || row.nt) &&
    (!q || `${row.content}\n${row.qty}\n${row.date ? dmy(row.date) : ''}`.toLowerCase().includes(q)));

  const painters = [];
  const repaintChips = () => painters.forEach(paint => paint());
  $('rows').closest('table').classList.toggle('compact', compact);
  $('schedHint').hidden = compact;
  $$('#density button').forEach(b => {
    const on = (b.dataset.compact === '1') === compact;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  $('rows').replaceChildren(...rows.map(([row, i]) => {
    const tr = el('tr', { className: row.nt ? 'nt' : '' });
    tr.dataset.i = i;
    const chip = (key, label) => {
      const b = el('button', { type: 'button', className: 'chip ' + key });
      const paint = () => {
        let no = '';
        if (row[key] && row.date) {
          if (geo() && key === 'nt') {
            const n = geoRefs(state.schedule).filter(ref => ref.i === i).length;
            if (n > 1) no = ' ×' + n;
          } else no = ' ' + docNo(state.schedule, i, key);
        }
        b.replaceChildren(icon(row[key] ? 'check' : 'plus'), (compact ? key.toUpperCase() : label) + no);
        b.setAttribute('aria-pressed', String(!!row[key]));
      };
      b.onclick = () => { row[key] = !row[key]; repaintChips(); tr.className = row.nt ? 'nt' : ''; changed(); };
      painters.push(paint);
      paint();
      return b;
    };
    const day = el('div', { className: 'day', textContent: weekday(row.date) });
    const warn = check => {
      const box = el('div', { className: 'rowwarn' });
      const paint = () => {
        const text = check(i);
        box.hidden = !text;
        box.replaceChildren(icon('alert'), text);
      };
      painters.push(paint);
      paint();
      return box;
    };
    const field = (key, node) => {
      node.value = row[key];
      node.setAttribute('aria-label', { date: 'Ngày', content: 'Nội dung công việc', qty: 'Khối lượng' }[key]);
      node.oninput = () => {
        const oldDate = row.date;
        row[key] = node.value;
        if (key === 'date') {
          // Ngày trong biên bản đã sửa tay đi theo ngày của dòng, trừ ngày người dùng đã chọn khác.
          for (const [k, edit] of Object.entries(state.edits))
            if (ownedBy(k, row.id))
              for (const p of ['date', 'start', 'end', 'fillDate']) if (edit[p] === oldDate) edit[p] = row.date;
          day.textContent = weekday(row.date);
        }
        repaintChips();
        changed();
      };
      return node;
    };
    const area = (key, placeholder) => field(key, el('textarea', { rows: Math.max(1, row[key].split('\n').length), placeholder }));
    // Dạng gọn chỉ thấy dòng đầu: ghi rõ còn bao nhiêu dòng bị ẩn.
    const hidden = key => {
      const box = el('div', { className: 'morelines' });
      const paint = () => {
        const n = row[key].split('\n').filter(s => s.trim()).length - 1;
        box.hidden = n < 1;
        box.textContent = `+${n} dòng`;
      };
      painters.push(paint);
      paint();
      return box;
    };
    tr.append(
      el('td', { className: 'stt', textContent: i + 1 }),
      el('td', { className: 'c-date' }, field('date', el('input', { type: 'date', title: weekday(row.date) })), day, warn(dateWarning)),
      el('td', { className: 'c-chips' }, el('div', { className: 'chips' }, chip('nk', 'Nhật ký'), chip('nt', 'Nghiệm thu'))),
      el('td', { className: 'c-content' }, area('content', 'Nội dung công việc'), hidden('content')),
      el('td', { className: 'c-qty' }, area('qty', 'Khối lượng'), hidden('qty'), warn(qtyWarning)),
      el('td', { className: 'rowtools' },
        el('button', { className: 'btn ghost icon', title: 'Chèn ngày bên dưới', onclick: () => insertRow(i + 1) }, icon('plus')),
        el('button', { className: 'btn ghost danger icon', title: 'Xoá dòng này', onclick: () => removeRow(i) }, icon('close'))));
    return tr;
  }));
  if (!rows.length) $('rows').append(el('tr', {}, el('td', { colSpan: 6, className: 'hint', textContent: 'Không có dòng nào khớp.' })));
}

function insertRow(at) {
  const prev = state.schedule[at - 1];
  const d = prev && prev.date ? new Date(prev.date + 'T00:00:00Z') : new Date();
  if (prev) d.setUTCDate(d.getUTCDate() + 1);
  state.schedule.splice(at, 0, { id: newId(), nt: false, nk: true, date: d.toISOString().slice(0, 10), content: '', qty: '' });
  resetFilter();
  state.dirty = true;
  persist();
  tab = 'lich';
  show();
  const tr = document.querySelector(`#rows tr[data-i="${at}"]`);
  tr.scrollIntoView({ block: 'center' });
  tr.querySelector('textarea').focus();
}

function removeRow(i) {
  const row = state.schedule[i];
  const kept = Object.entries(state.edits).filter(([k]) => ownedBy(k, row.id));
  state.schedule.splice(i, 1);
  kept.forEach(([k]) => delete state.edits[k]);
  state.dirty = true;
  persist();
  if (!state.schedule.length) {
    previous = null;
    try { localStorage.removeItem(MODES[mode].key); } catch { /* bỏ qua */ }
  }
  show();
  toast(`Đã xoá dòng ${i + 1}.`, { ms: 7000, action: { label: 'Hoàn tác', run: () => {
    state.schedule.splice(i, 0, row);
    Object.assign(state.edits, Object.fromEntries(kept));
    persist();
    show();
  } } });
}

/* ---------- Biên bản nghiệm thu ---------- */
function renderRecords() {
  const refs = recordRefs();
  $('bbSplit').hidden = !refs.length;
  $('bbNone').hidden = !!refs.length;
  if (!refs.length) return;
  if (!refs.some(ref => ref.key === selected)) selected = refs[0].key;

  const items = new Map();
  const paintItem = ref => {
    const row = state.schedule[ref.i], rec = record(ref);
    const title = el('b', {}, `Số ${rec.number}/${ref.type} · ${dmy(row.date)}`);
    if (rec.warnings.length || state.conflicts[ref.key]) title.append(el('span', { className: 'pill warn' }, icon('alert'), 'kiểm tra'));
    if (state.edits[ref.key]) title.append(el('span', { className: 'pill edit', textContent: 'đã sửa' }));
    const what = ref.hole ? `${GEO_TYPES[ref.type].name} · ${ref.hole.label}` : ref.kind ? NT_KINDS[ref.kind].name : lines(rec.subjects).join(' · ') || '(chưa có đối tượng)';
    items.get(ref.key).replaceChildren(title, el('span', { className: 'sub', textContent: what }));
  };
  $('recordList').replaceChildren(...refs.map(ref => {
    const button = el('button', { className: 'item' + (ref.key === selected ? ' on' : ''), onclick: () => { selected = ref.key; renderRecords(); } });
    items.set(ref.key, button);
    paintItem(ref);
    return button;
  }));
  const current = refs.find(ref => ref.key === selected);
  renderEditor(current, () => paintItem(current));
  renderTimes(refs, paintItem);
}

/* Giờ lấp của mọi hố khoan trên một bảng, khỏi mở từng biên bản. */
function renderTimes(refs, repaint) {
  const list = geo() ? refs.filter(r => r.type === 'NTLLK') : [];
  $('times').hidden = !list.length;
  if (!list.length) return;
  const count = () => {
    const left = list.filter(r => !String(record(r).time ?? '').trim()).length;
    $('timesNote').textContent = left ? `còn ${left}/${list.length} hố chưa nhập` : `đã nhập đủ ${list.length} hố`;
  };
  $('timesRows').replaceChildren(...list.map(ref => {
    const input = el('input', { type: 'text', value: record(ref).time ?? '', placeholder: 'vd: 16 giờ 50 phút' });
    input.setAttribute('aria-label', `Giờ lấp hố ${ref.hole.label}`);
    input.oninput = () => {
      state.edits[ref.key] = { ...structuredClone(record(ref)), time: input.value };
      changed();
      repaint(ref);
      count();
      if (ref.key === selected) renderEditor(ref, () => repaint(ref));
    };
    return el('label', {}, `${ref.number}/NTLLK · ${ref.hole.label} · ${dmy(state.schedule[ref.i].date)}`, input);
  }));
  count();
}

function renderEditor(ref, repaint) {
  const row = state.schedule[ref.i], key = ref.key;
  const rec = structuredClone(record(ref));
  const auto = suggest(ref);
  const reset = el('button', { className: 'btn ghost', disabled: !state.edits[key], onclick: () => {
    const old = state.edits[key], clash = state.conflicts[key];
    const redraw = () => { persist(); updateCounts(); renderRecords(); };
    delete state.edits[key];
    delete state.conflicts[key];
    redraw();
    toast('Đã lấy lại nội dung đề xuất.', { ms: 7000, action: { label: 'Hoàn tác', run: () => {
      state.edits[key] = old;
      if (clash) state.conflicts[key] = clash;
      redraw();
    } } });
  } }, icon('reset'), 'Đề xuất lại từ lịch');
  const touch = () => {
    state.edits[key] = rec;
    reset.disabled = false;
    changed();
    repaint();
    if (ref.type === 'NTLLK') renderTimes(recordRefs(), () => repaint());
  };

  const input = (obj, prop, type = 'text', label = '') => {
    const node = el('input', { type, value: obj[prop], oninput: e => { obj[prop] = e.target.value; touch(); } });
    if (label) node.setAttribute('aria-label', label);
    return node;
  };
  const area = (obj, prop, label) => {
    const node = el('textarea', { value: obj[prop], rows: Math.max(1, String(obj[prop]).split('\n').length), oninput: e => { obj[prop] = e.target.value; touch(); } });
    node.setAttribute('aria-label', label);
    return node;
  };
  const field = (text, node) => el('label', {}, text, node);
  const heading = (text, note = '') => el('h3', {}, text + ' ', el('small', { textContent: note }));
  // để trống = quay về số tự đánh
  const numberInput = el('input', { type: 'text', value: rec.number, placeholder: auto.number,
    oninput: e => { rec.number = e.target.value; rec.numberEdited = !!rec.number.trim(); touch(); } });

  /* Bảng sửa được: cols = [{ key, title, width, long }]; numbered = có cột TT tự đánh. */
  const grid = (list, cols, numbered) => {
    const tbody = el('tbody');
    const draw = () => { const nos = itemNos(list); tbody.replaceChildren(...list.map((it, j) => el('tr', {},
      ...(numbered ? [el('td', { className: 'stt', textContent: nos[j] })] : []),
      ...cols.map(c => el('td', {}, c.long ? area(it, c.key, c.title) : input(it, c.key, 'text', c.title))),
      el('td', {}, el('button', { className: 'btn ghost danger icon', title: 'Xoá dòng', onclick: () => { list.splice(j, 1); touch(); draw(); } }, icon('close')))))); };
    draw();
    const head = [...(numbered ? [{ title: 'TT', width: 36 }] : []), ...cols, { title: '', width: 40 }];
    return [
      el('div', { className: 'scroll' }, el('table', { className: 'items' },
        el('thead', {}, el('tr', {}, ...head.map(c => el('th', { textContent: c.title, style: c.width ? `width:${c.width}px` : '' })))),
        tbody)),
      el('button', { className: 'btn', onclick: () => { list.push(Object.fromEntries(cols.map(c => [c.key, '']))); touch(); draw(); } }, icon('plus'), 'Thêm dòng'),
    ];
  };

  const body = [];
  if (rec.hangMuc !== undefined) body.push(el('div', { className: 'fields' }, field('Hạng mục', input(rec, 'hangMuc'))));
  if (ref.type === 'LMVL') {
    body.push(heading('IV.2 Khối lượng mẫu', '— nguyên dạng lấy theo số lần VST, không nguyên dạng theo số lần SPT'),
      ...grid(rec.samples, [{ key: 'hole', title: 'Hố khoan', long: true }, { key: 'nd', title: 'Nguyên dạng', width: 110 },
        { key: 'knd', title: 'Không nguyên dạng', width: 130 }, { key: 'total', title: 'Tổng số mẫu', width: 110 }], true));
  } else if (ref.type === 'NTLLK') {
    body.push(heading('IV.2 Lấp hố khoan', '— giờ để trống sẽ in dấu chấm để ghi tay'),
      el('div', { className: 'fields' },
        field('Hố khoan', input(rec, 'holeLabel')),
        field('Giờ lấp (vd: 16 giờ 50 phút)', input(rec, 'time')),
        field('Ngày lấp', input(rec, 'fillDate', 'date'))),
      ...grid(rec.layers, [{ key: 'no', title: 'Lần', long: true, width: 56 }, { key: 'from', title: 'Từ', width: 70 }, { key: 'to', title: 'Đến', width: 70 },
        { key: 'layer', title: 'Địa tầng', long: true }, { key: 'material', title: 'Vật liệu lấp', long: true, width: 120 },
        { key: 'thick', title: 'Bề dày', width: 70 }, { key: 'note', title: 'Ghi chú', width: 80 }], false));
  } else if (ref.kind) {
    const text = (key, label) => rec[key] === undefined ? [] : [field(label, area(rec, key, label))];
    body.push(el('div', { className: 'fields' }, ...text('at', 'Địa điểm (sau chữ "Tại")'), ...text('labName', 'Tên phòng thí nghiệm'),
      ...text('labWho', 'Người của phòng thí nghiệm (Ông: … / Bà: …)'), ...text('labRole', 'Chức vụ')),
    ...text('cert', 'Giấy chứng nhận phòng thí nghiệm'), ...text('tests', 'Danh mục chỉ tiêu thí nghiệm của'));
    for (const t of rec.tables) {
      const def = NT_TABLES[t.def];
      body.push(heading(def.label || 'Nhân sự'), ...(t.def === 'staff' ? [area(t, 'title', 'Tên đội')] : []), ...grid(t.rows, def.cols, def.numbered));
    }
    if (ref.kind !== 'TD') body.push(heading('V. Kết luận'), area(rec, 'conclusions', 'Kết luận'));
  } else {
    body.push(heading('IV.2 Khối lượng khảo sát'),
      el('div', { className: 'fields' }, field('Tên nhóm trong bảng', input(rec, 'group'))),
      ...grid(rec.items, [{ key: 'name', title: 'Nội dung công việc', long: true }, { key: 'unit', title: 'Đơn vị', width: 90 },
        { key: 'qty', title: 'Khối lượng', width: 110 }], true),
      heading('V. Kết luận', '— mỗi dòng một mục'),
      area(rec, 'conclusions', 'Kết luận'));
  }

  const title = ref.hole ? `${GEO_TYPES[ref.type].name} · ${ref.hole.label} · ${dmy(row.date)}` : ref.kind ? `${NT_KINDS[ref.kind].name} · ${dmy(row.date)}` : `Biên bản ngày ${dmy(row.date)}`;
  $('editor').replaceChildren(
    el('div', { className: 'editor-head' },
      el('h2', { textContent: title }),
      el('div', {}, reset, ' ',
        el('button', { className: 'btn primary', onclick: () => run(async () => {
          const now = record(ref);
          download(await makeRecord(ref), fileNames([[now.number, now.date, prefixOf(ref)]])[0]);
        }) }, icon('download'), 'Tải biên bản này'))),
    ...auto.warnings.map(w => el('div', { className: 'notice' }, icon('alert'), el('span', { textContent: w }))),
    ...(state.conflicts[key] ? [el('div', { className: 'notice' }, icon('alert'), el('span', { textContent: conflictText(state.conflicts[key]) }),
      el('button', { className: 'btn', onclick: () => { delete state.conflicts[key]; persist(); updateCounts(); renderRecords(); } }, 'Đã xem'))] : []),
    heading('Thông tin chung', '— ngày để trống sẽ lấy theo ngày trong lịch'),
    el('div', { className: 'fields' },
      field(`Số biên bản (…/${ref.type})`, numberInput),
      field('Ngày lập', input(rec, 'date', 'date')),
      field('Bắt đầu kiểm tra', input(rec, 'start', 'date')),
      field('Kết thúc kiểm tra', input(rec, 'end', 'date'))),
    heading('I. Đối tượng kiểm tra', '— mỗi dòng một mục'),
    area(rec, 'subjects', 'Đối tượng kiểm tra'),
    ...body);
}

/* ---------- Tổng hợp khối lượng ---------- */
function renderSummary() {
  const cells = (tag, values) => el('tr', {}, ...values.map(v => el(tag, { textContent: v })));
  const table = (head, rows, foot) => el('div', { className: 'card scroll' }, el('table', { className: 'sum' },
    el('thead', {}, cells('th', head)),
    el('tbody', {}, ...rows.map(r => cells('td', r))),
    ...(foot ? [el('tfoot', {}, cells('td', foot))] : [])));
  const note = text => el('div', { className: 'notice' }, icon('alert'), el('span', { textContent: text }));
  const num = n => String(n).replace('.', ',');
  const empty = el('p', { className: 'hint', textContent: 'Chưa có khối lượng nào để cộng.' });
  let content;
  if (geo()) {
    const { rows, total } = holeSummary(state.schedule, state.holes || {});
    content = rows.length ? [table(['Hố khoan', 'Số ngày khoan', 'Mét khoan', 'Mẫu đất', 'SPT', 'VST', 'Độ sâu bảng lấp (m)'],
      rows.map(h => [cap(h.label), h.days, num(h.meters), h.samples, h.spt, h.vst, h.depth === null ? '—' : num(h.depth)]),
      ['Tổng', '', num(total.meters), total.samples, total.spt, total.vst, ''])] : [empty];
    const assigned = rows.reduce((sum, h) => sum + h.meters + h.samples + h.spt + h.vst, 0);
    if (rows.length && Math.abs(assigned - (total.meters + total.samples + total.spt + total.vst)) > 0.001)
      content.push(note('Dòng "Tổng" gồm cả khối lượng chưa gán được cho hố nào; xem tab Cần xem lại.'));
  } else {
    const { rows, skipped } = workSummary(state.schedule, state.convert);
    content = rows.length ? [table(['Nội dung công việc', 'Đơn vị', 'Khối lượng', 'Số ngày'],
      rows.map(r => [r.name, r.unit, r.qty, r.days]))] : [empty];
    if (skipped.length) content.push(note(`Chưa cộng khối lượng không đọc được thành số ở dòng ${[...new Set(skipped)].join(', ')} của lịch.`));
  }
  $('summaryBox').replaceChildren(...content);
}

/* ---------- Nhật ký ---------- */
function renderDiaries() {
  const rows = diaryRows();
  $('nkNone').hidden = !!rows.length;
  $('diaries').replaceChildren(...rows.map(row => {
    const items = diaryItems(row);
    const warning = geo() ? geoRowProblems(row).map(p => p.text).join(' ')
      : qtyMismatch(row) ? 'Số dòng khối lượng không khớp số công việc' : '';
    return el('article', { className: 'card diary' },
      el('header', {}, el('b', { textContent: `Số ${diaryNo(row)} · ${dmy(row.date)}` }), el('span', { textContent: weekday(row.date) })),
      el('ol', {}, ...(items.length ? items.map(it => {
        const li = el('li', {}, it.name + ' ');
        if (it.qty) li.append(el('span', { className: 'qty', textContent: `${it.qty} ${it.unit}`.trim() }));
        return li;
      }) : [el('li', { textContent: '(chưa có nội dung)' })])),
      ...(warning ? [el('div', { className: 'notice' }, icon('alert'), el('span', { textContent: geo() ? warning : warning + ' — kiểm tra lại.' }))] : []),
      el('footer', {},
        el('button', { className: 'btn ghost', onclick: () => showRow(state.schedule.indexOf(row)) }, icon('pencil'), 'Sửa'),
        el('button', { className: 'btn', onclick: () => run(async () => download(await makeDiary(row), fileNames([[diaryNo(row), row.date, 'NK']])[0])) }, icon('download'), 'Tải')));
  }));
}

/* ---------- Nạp dữ liệu ---------- */
/* Chỉ hỏi khi sắp thay mất phần người dùng đã tự nhập. */
function confirmReplace(keepsRecords = false) {
  const old = state.schedule.length ? state : previous;
  return !old || old.dirty === false || confirm(keepsRecords
    ? 'Lịch sẽ được thay bằng nội dung Excel (chỗ bạn sửa trên bảng lịch sẽ mất). Biên bản bạn đã sửa tay được giữ lại. Tiếp tục?'
    : 'Dữ liệu bạn đã nhập hoặc sửa trước đó sẽ bị thay thế. Tiếp tục?');
}

function load(data) {
  // Tuỳ chọn tô vàng không lấy theo dữ liệu đã lưu: mỗi lần mở trang đều mặc định bỏ.
  const { mode: _, project: __, ...rest } = withIds(data);
  state = { ...blank(), ...rest, noHighlight: state.noHighlight };
  selected = null;
  tab = 'lich';
  resetFilter();
  persist();
  show();
  window.scrollTo(0, 0);
}

/* Thông tin chung đã sửa đi theo công trình, không mất khi nhập lịch Excel khác. */
const keptInfo = () => structuredClone((state.schedule.length ? state.info : previous?.info) || {});

/* carry: nhập lại lịch của cùng công trình, giữ biên bản đã sửa tay. */
async function loadSchedule(buf, what, info, carry) {
  const sheets = await readSheets(buf);
  const schedule = scheduleFromSheet(sheets[0].rows);
  const holes = holeSheets(sheets);
  const current = state.schedule.length ? state : previous;
  const old = carry && current && Object.keys(current.edits || {}).length ? structuredClone(current) : null;
  let next = withIds({ schedule, info, holes: geo() ? holes : {}, sheets: geo() ? dataSheets(sheets) : {} });
  let kept = null;
  if (old) {
    const convert = old.convert ?? true;
    kept = carryEdits({ ...blank(), ...withIds(old) }, { ...next, convert });
    const count = Object.keys(kept.edits).length;
    next = { ...next, convert, edits: kept.edits, conflicts: kept.conflicts, dirty: count > 0 };
  }
  load(next);
  const notes = [`Đã ${what} ${schedule.length} dòng.`];
  const count = kept ? Object.keys(kept.edits).length : 0;
  const clashes = kept ? Object.keys(kept.conflicts).length : 0;
  if (count) notes.push(`Giữ lại ${count} biên bản đã sửa tay.`);
  if (clashes) notes.push(`${clashes} biên bản có chỗ Excel cũng đổi.`);
  if (kept?.lost) notes.push(`${kept.lost} biên bản sửa tay không còn dòng tương ứng nên bị bỏ.`);
  const found = Object.keys(holes).length;
  if (!geo() && found) notes.push('File có bảng lấp hố khoan: nếu là hồ sơ địa chất, chọn "Địa chất" rồi nhập lại.');
  if (geo() && !found) notes.push('File không có sheet bảng lấp hố khoan.');
  const years = [...new Set(schedule.map(r => r.date.slice(0, 4)))];
  if (years.length > 1) notes.push(`Lịch kéo qua các năm ${years.join(', ')}, kiểm tra lại cột ngày.`);
  const doubtful = state.schedule.filter((_, i) => dateWarning(i) || qtyWarning(i)).length;
  if (doubtful) notes.push(`${doubtful} dòng có cảnh báo trong bảng.`);
  const undo = kept && (kept.lost || clashes) ? { label: 'Hoàn tác', run: () => { load(old); toast('Đã trở lại dữ liệu trước khi nhập.'); } } : null;
  toast(notes.join(' '), notes.length > 1 ? { ms: 12000, action: undo } : {});
}

/* Lý do dữ liệu đã lưu không dùng được, '' nếu đủ trường. Kiểm tra trước khi nạp để không hỏng phiên đang làm. */
function dataError(data) {
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const strings = (x, ...keys) => isObj(x) && keys.every(k => typeof x[k] === 'string');
  const list = (x, ...keys) => Array.isArray(x) && x.every(v => strings(v, ...keys));
  if (!isObj(data) || !Array.isArray(data.schedule)) return 'File không đúng định dạng dữ liệu';
  const bad = data.schedule.findIndex(r => !strings(r, 'date', 'content', 'qty'));
  if (bad >= 0) return `Dòng ${bad + 1} của lịch thiếu ngày, nội dung hoặc khối lượng`;
  const { edits = {}, info = {} } = data;
  const layer = ['no', 'from', 'to', 'layer', 'material', 'thick', 'note'];
  const record = e => strings(e, 'date', 'start', 'end', 'subjects') && (
    e.samples ? list(e.samples, 'hole', 'nd', 'knd', 'total')
    : e.layers ? list(e.layers, ...layer) && strings(e, 'hangMuc', 'holeLabel', 'time', 'fillDate')
    : e.tables ? strings(e, 'conclusions', 'at') && list(e.tables, 'def', 'title') && e.tables.every(t => NT_TABLES[t.def] && Array.isArray(t.rows) && t.rows.every(isObj))
    : strings(e, 'group', 'conclusions') && list(e.items, 'name', 'unit', 'qty'));
  if (!isObj(edits) || !Object.values(edits).every(record)) return 'Biên bản đã sửa trong file bị thiếu trường';
  const { holes = {} } = data;
  if (!isObj(holes) || !Object.values(holes).every(v => list(v, ...layer))) return 'Bảng lấp hố khoan trong file bị sai định dạng';
  const { sheets = {} } = data;
  const rows = x => x === undefined || (Array.isArray(x) && x.every(isObj));
  if (!isObj(sheets) || !['teams', 'machines', 'points', 'works'].every(k => rows(sheets[k])) || !(sheets.teams || []).every(t => strings(t, 'no', 'bridges') && rows(t.rows ?? null))
    || (sheets.lab !== undefined && !(strings(sheets.lab, 'name', 'code', 'cert', 'manpower', 'equipment') && rows(sheets.lab.staff ?? null) && rows(sheets.lab.devices ?? null)))
    || !isObj(sheets.times ?? {})) return 'Các sheet dữ liệu địa chất trong file bị sai định dạng';
  const { conflicts = {} } = data;
  if (!isObj(conflicts) || !Object.values(conflicts).every(v => Array.isArray(v) && v.every(f => typeof f === 'string')))
    return 'Ghi chú xung đột trong file bị sai định dạng';
  const field = ([k, v]) => k === 'supervisors' || k === 'surveyors' ? list(v, 'title', 'name', 'role') : typeof v === 'string';
  if (!isObj(info) || !Object.entries(info).every(field)) return 'Thông tin chung trong file bị sai định dạng';
  return '';
}

async function openFile(file) {
  try {
    const name = file.name.toLowerCase();
    if (name.endsWith('.xlsx')) {
      if (confirmReplace(true)) await loadSchedule(await file.arrayBuffer(), 'nhập', keptInfo(), true);
    } else if (name.endsWith('.json')) {
      const data = JSON.parse(await file.text());
      const problem = dataError(data);
      if (problem) throw new Error(problem);
      if (PROJECT && data.project && data.project !== PROJECT
        && !confirm(`File này lưu từ dự án "${data.project}", còn trang đang mở dự án "${PROJECT}". Vẫn mở?`)) return;
      if (ASSETS.only && (data.mode || 'dh') !== ASSETS.only) throw new Error(`Trang này chỉ mở hồ sơ ${MODES[ASSETS.only].label}`);
      setMode(data.mode === 'dc' ? 'dc' : 'dh');     // file lưu trước đây không ghi loại: là địa hình
      if (confirmReplace()) { load({ ...data, dirty: true }); toast('Đã mở dữ liệu.'); }
    } else throw new Error('Chỉ nhận file .xlsx hoặc .json');
  } catch (err) { console.error(err); toast('Không đọc được file: ' + err.message, { error: true }); }
}

/* Bản trên máy nhúng lịch thật của dự án: nạp lại như nhập chính file Excel đó. */
async function loadSample() {
  const real = !!PROJECT;
  if (!confirmReplace(real)) return;
  try { await loadSchedule(b64(MODES[mode].sample), real ? 'mở lịch dự án,' : 'tải dữ liệu mẫu,', real ? keptInfo() : {}, real); }
  catch (err) { console.error(err); toast((real ? 'Không mở được lịch dự án: ' : 'Không tải được dữ liệu mẫu: ') + err.message, { error: true }); }
}

/* ---------- File mẫu Word ---------- */
function paintTemplates() {
  for (const [kind, id] of [['nk', 'tplNkName'], ['bb', 'tplBbName']]) {
    $(id).textContent = tplNames[kind] || 'Mẫu gốc';
    document.querySelector(`[data-reset="${kind}"]`).hidden = !tplNames[kind];
  }
}

async function useTemplate(kind, file) {
  try {
    const buf = await file.arrayBuffer();
    // Thử trước để báo lỗi mẫu ngay.
    if (kind === 'bb' && geo()) {
      const parts = await unzip(buf);
      for (const suffix of ['LMVL', 'NTTP', 'NTLLK']) keepBlock(parseXml(parts.get('word/document.xml')), suffix);
    } else if (kind === 'nk') {
      if (diaryRows()[0]) await buildDoc(buf, diaryFill(), diaryRows()[0], state);
    } else if (recordRefs()[0]) await buildDoc(buf, fillRecordXml, record(recordRefs()[0]), state);
    templates[kind] = buf;
    tplNames[kind] = file.name;
    paintTemplates();
    await loadDefaults();
    toast(`Đang dùng mẫu "${file.name}".`);
  } catch (err) { console.error(err); toast('Không dùng được mẫu: ' + err.message, { error: true }); }
}

/* ---------- Sự kiện ---------- */
const onFile = (id, fn) => { $(id).onchange = e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) fn(file);
}; };

['inXlsx', 'inJson', 'emptyXlsx', 'emptyJson'].forEach(id => onFile(id, openFile));
onFile('inTplNk', f => useTemplate('nk', f));
onFile('inTplBb', f => useTemplate('bb', f));
$$('[data-reset]').forEach(b => { b.onclick = () => {
  const kind = b.dataset.reset;
  templates[kind] = MODES[mode].builtin[kind];
  tplNames[kind] = null;
  paintTemplates();
  loadDefaults();
}; });

$('goSoat').onclick = () => go('soat');
const showMenu = open => {
  $('moreMenu').hidden = !open;
  $('moreBtn').setAttribute('aria-expanded', String(open));
};
$('moreBtn').onclick = e => { e.stopPropagation(); showMenu($('moreMenu').hidden); };
document.addEventListener('click', () => showMenu(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') showMenu(false); });
$$('#density button').forEach(b => { b.onclick = () => {
  compact = b.dataset.compact === '1';
  try { localStorage.setItem(COMPACT_KEY, compact ? '1' : '0'); } catch { /* bỏ qua */ }
  renderSchedule();
  syncOffsets();
}; });
$('loadSample').onclick = loadSample;
$('emptySample').onclick = loadSample;
$('emptyManual').onclick = () => {
  if (!confirmReplace()) return;
  state = { ...blank(), noHighlight: state.noHighlight, info: keptInfo() };
  previous = null;
  insertRow(0);
};
$('restore').onclick = () => { load(previous); toast('Đã mở lại phiên trước.'); };
$('saveJson').onclick = () => {
  download(new Blob([JSON.stringify({ mode, project: PROJECT, ...state }, null, 1)], { type: 'application/json' }), `du-lieu-khao-sat${MODES[mode].file}.json`);
};
$('clearAll').onclick = () => {
  if (!confirm('Xoá toàn bộ dữ liệu đang nhập? Bấm "Lưu bản làm việc" trước nếu muốn giữ lại.')) return;
  state = { ...blank(), noHighlight: state.noHighlight };
  previous = null;
  try { localStorage.removeItem(MODES[mode].key); } catch { /* bỏ qua */ }
  show();
};

$('resetInfo').onclick = () => {
  const old = state.info;
  if (!Object.keys(old).length) return toast('Thông tin đang đúng theo mẫu.');
  state.info = {};
  persist();
  renderInfo();
  toast('Đã khôi phục theo mẫu.', { ms: 7000, action: { label: 'Hoàn tác', run: () => { state.info = old; persist(); renderInfo(); } } });
};
$$('.tab').forEach(b => { b.onclick = () => go(b.dataset.tab); });
$$('#mode button').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
$$('[data-export]').forEach(b => { b.onclick = () => exporters[b.dataset.export](); });
$$('[data-add]').forEach(b => { b.onclick = () => insertRow(state.schedule.length); });
$$('#filter button').forEach(b => { b.onclick = () => {
  filter = b.dataset.f;
  markFilter();
  renderSchedule();
  window.scrollTo(0, 0);
}; });
$('search').oninput = () => { renderSchedule(); window.scrollTo(0, 0); };
$('noHl').onchange = e => { state.noHighlight = e.target.checked; persist(); };
$('convert').onchange = e => { state.convert = e.target.checked; persist(); renderRecords(); };

/* Kéo thả file vào bất kỳ chỗ nào trên trang. */
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); document.body.classList.add('dragging'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
document.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('dragging');
  const file = e.dataTransfer.files[0];
  if (file) openFile(file);
});

if (PROJECT)
  for (const id of ['loadSample', 'emptySample']) {
    $(id).replaceChildren(icon('folder'), el('span', { className: 'lbl', textContent: 'Mở lịch dự án' }));
    $(id).title = 'Mở lịch dự án';
  }

/* Mở lên luôn trống; phiên tự lưu chỉ được mời mở lại. */
previous = savedSession();
paintTemplates();
const watcher = new ResizeObserver(syncOffsets);
$$('body > header, .toolbar').forEach(n => watcher.observe(n));
window.addEventListener('resize', syncOffsets);
show();
loadDefaults();
