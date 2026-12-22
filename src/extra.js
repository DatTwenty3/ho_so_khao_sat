/* Bìa và trang thông tin chung theo "Thông tin chung", tổng hợp khối lượng, xuất lịch ra Excel. */
'use strict';

/* ---------- Bìa, trang thông tin chung ---------- */
/* Chỉ thay những trường người dùng đã sửa; không sửa gì thì file giữ nguyên từng byte. */
const EXTRA_FIELDS = [
  { key: 'projectName', re: /dự án:\s*(.*?)\.?\s*$/i },
  { key: 'location', re: /Địa điểm(?: xây dựng)?:\s*(.*?)\.?\s*$/i },
  { key: 'phase', re: /Bước:\s*(?:Lập\s+)?(.*?)\.?\s*$/i },
  { key: 'investor', re: /Chủ đầu tư:\s*(.*?)\.?\s*$/i },
  { key: 'supervisorCompany', re: /Nhà thầu giám sát khảo sát:\s*(.*?)\.?\s*$/i },
  { key: 'contractDate', re: /Hợp đồng số:?\s+.*?\s+ngày\s+(\d[\d/-]*\d)/i },
  { key: 'contractNo', re: /Hợp đồng số:?\s+(.*?)\s+ngày\s/i },
  { key: 'place', re: /^\s*([^,]+?)\s*,\s*THÁNG\s/ },
];
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsRe = s => new RegExp('(' + s.trim().split(/\s+/).map(escapeRe).join('\\s*') + ')', 'i');

/* So danh sách người đã sửa với mẫu: đổi tên (cùng chức vụ hoặc cùng vị trí), đổi chức vụ/danh xưng,
   còn lại là thêm/bớt người — không tự chèn vào mẫu được. Người ký biên bản không dùng ở đây: chữ ký của
   trang này là đại diện các đơn vị. */
function peopleChanges(info, defaults) {
  const renames = new Map(), updates = [];
  let unmatched = 0;
  for (const key of ['supervisors', 'surveyors']) {
    if (info[key]) {
      const before = defaults[key] || [], after = info[key];
      const gone = before.filter(a => !after.some(b => b.name === a.name));
      const added = after.filter(b => !before.some(a => a.name === b.name));
      for (const person of [...gone]) {
        const at = added.findIndex(b => b.role === person.role);
        const to = at >= 0 ? added[at] : added.length === gone.length ? added[0] : null;
        if (!to || !to.name.trim()) continue;
        renames.set(person.name, to.name.trim());
        added.splice(added.indexOf(to), 1);
        gone.splice(gone.indexOf(person), 1);
        if (to.role !== person.role || to.title !== person.title) updates.push(to);
      }
      for (const b of after) {
        const a = before.find(x => x.name === b.name);
        if (a && (a.role !== b.role || a.title !== b.title)) updates.push(b);
      }
      unmatched += gone.length + added.length;
    }
  }
  return { renames, updates, unmatched };
}

/* Thay nhóm 1 của regex trong các nút chữ; chỗ đang viết hoa toàn bộ thì giá trị mới cũng viết hoa. */
function replaceKeepingCase(ts, re, value) {
  const found = re.exec(ts.map(t => t.textContent).join(''));
  if (!found) return;
  const old = found[1];
  const upper = old === old.toLocaleUpperCase('vi') && old !== old.toLocaleLowerCase('vi');
  let next = upper ? value.toLocaleUpperCase('vi') : value;
  if (!upper && /^\p{Ll}/u.test(old)) next = next.charAt(0).toLocaleLowerCase('vi') + next.slice(1);
  replaceAcross(ts, re, next);
}

function fillExtraXml(doc, info, defaults) {
  const oneLine = v => String(v).replace(/\s*\n\s*/g, ' ').trim().replace(/\.+$/, '');
  const all = [...doc.getElementsByTagNameNS(W, 'p')];
  for (const f of EXTRA_FIELDS) {
    if (info[f.key] === undefined || !oneLine(info[f.key])) continue;
    for (const p of all) if (f.re.test(textOf(p))) replaceKeepingCase(tNodes(p), f.re, oneLine(info[f.key]));
  }
  // Tên công ty và tên người còn nằm ở khối chữ ký, có thể ngắt qua nhiều đoạn trong một ô: dò theo từng ô.
  const units = [...doc.getElementsByTagNameNS(W, 'tc'), ...all.filter(p => p.parentNode.localName !== 'tc')];
  const { renames, updates } = peopleChanges(info, defaults);
  const swaps = [...renames];
  for (const key of ['supervisorCompany', 'surveyCompany', 'investor'])
    if (info[key] !== undefined && defaults[key] && oneLine(info[key])) swaps.push([defaults[key], oneLine(info[key])]);
  for (const unit of units)
    for (const [from, to] of swaps) if (from.trim() && from !== to) replaceKeepingCase(tNodes(unit), wordsRe(from), to);

  // Mỗi người một dòng bảng (tên | chức vụ), hoặc cả hai trong cùng một đoạn.
  const spots = [...doc.getElementsByTagNameNS(W, 'tr')].map(tr => kids(tr, 'tc')).filter(cells => cells.length > 1)
    .concat(all.filter(p => p.parentNode.localName !== 'tc').map(p => [p, p]));
  for (const person of updates)
    for (const [who, role] of spots) {
      if (!textOf(who).includes(person.name) || !/Chức vụ\s*:/.test(textOf(role))) continue;
      replaceAcross(tNodes(who), /(Ông|Bà)\s*:/, person.title);
      replaceAcross(tNodes(role), /Chức vụ\s*:\s*(.*?)\s*$/, person.role.trim());
    }
}

/* Trả về nội dung file (Uint8Array): bản gốc nếu không có gì đổi. */
async function buildExtra(template, info, defaults) {
  const files = await unzip(template);
  const doc = parseXml(files.get('word/document.xml'));
  const before = new XMLSerializer().serializeToString(doc);
  fillExtraXml(doc, info, defaults);
  if (new XMLSerializer().serializeToString(doc) === before) return new Uint8Array(template);
  files.set('word/document.xml', serializeXml(doc));
  return new Uint8Array(await zip(files).arrayBuffer());
}

/* ---------- Tổng hợp khối lượng ---------- */
/* Địa hình: cộng theo công việc và đơn vị. skipped = số khối lượng không đọc được số nên không cộng. */
function workSummary(schedule, convert) {
  const map = new Map();
  const skipped = [];
  schedule.forEach((row, i) => {
    for (const it of dayItems(row)) {
      if (isAccept(it.name) || !it.qty) continue;
      const n = parseNum(it.qty);
      if (n === null) { skipped.push(i + 1); continue; }
      const id = keyOf(it.name) + '|' + it.unit;
      if (!map.has(id)) map.set(id, { name: cap(baseName(it.name)), unit: it.unit, sum: 0, days: new Set() });
      map.get(id).sum += n;
      map.get(id).days.add(i);
    }
  });
  const rows = [...map.values()].map(({ name, unit, sum, days }) => {
    if (convert && (unit === 'm' || unit === 'ha')) { sum /= 100; unit = '100' + unit; }
    return { name, unit, qty: fmtNum(sum, unit), days: days.size };
  });
  return { rows, skipped };
}

/* Địa chất: mỗi hố một dòng. */
function holeSummary(schedule, holes) {
  const found = new Map();
  schedule.forEach(row => drilled(row).forEach(h => {
    const item = found.get(h.key) || { ...h, days: 0 };
    item.days++;
    found.set(h.key, item);
  }));
  const rows = [...found.values()].map(hole => {
    const { sum } = holeTotals(schedule, hole.key, schedule.length - 1);
    const top = holes[hole.key]?.length ? parseNum(holes[hole.key][0].from) : null;
    return { ...hole, ...sum, depth: top === null ? null : Math.abs(top) };
  });
  const total = holeTotals(schedule, null, schedule.length - 1).sum;
  return { rows, total };
}

/* ---------- Xuất lịch ra Excel ---------- */
const xmlText = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* rows: mảng dòng, mỗi dòng là mảng ô { v, s } (s: kiểu 1 tiêu đề, 2 chữ nhiều dòng, 3 căn giữa). */
function sheetXml(rows, widths) {
  const col = i => String.fromCharCode(65 + i);
  const cell = (c, r, i) => {
    if (!c) return '';
    const ref = `${col(i)}${r + 1}`, s = c.s ? ` s="${c.s}"` : '';
    if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(c.v ?? '')}</t></is></c>`;
  };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rows.map((cells, r) => `<row r="${r + 1}">${cells.map((c, i) => cell(c, r, i)).join('')}</row>`).join('')}</sheetData>`
    + '</worksheet>';
}

function workbookBlob(sheets) {
  const ns = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files = new Map();
  const put = (name, text) => files.set(name, enc.encode(head + text));
  put('[Content_Types].xml', `<Types xmlns="${ns}/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>`
    + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('') + '</Types>');
  put('_rels/.rels', `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  put('xl/workbook.xml', `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>`
    + sheets.map((sh, i) => `<sheet name="${xmlText(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${ns}/package/2006/relationships">`
    + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  const side = n => `<${n} style="thin"><color rgb="FF999999"/></${n}>`;
  const xf = (font, fill, border, align) => `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  put('xl/styles.xml', `<styleSheet xmlns="${ns}/spreadsheetml/2006/main">`
    + '<fonts count="2"><font><sz val="12"/><name val="Times New Roman"/></font><font><b/><sz val="12"/><name val="Times New Roman"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills>'
    + `<borders count="2"><border/><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}</border></borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + xf(1, 2, 1, 'horizontal="center" vertical="center" wrapText="1"')
    + xf(0, 0, 1, 'vertical="top" wrapText="1"')
    + xf(0, 0, 1, 'horizontal="center" vertical="top" wrapText="1"')
    + '</cellXfs></styleSheet>');
  sheets.forEach((sh, i) => put(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh.rows, sh.widths).replace(head, '')));
  return zip(files);
}

/* Lịch (và bảng lấp hố khoan) theo đúng bố cục mà "Nhập Excel" đọc được. Dòng chưa có ngày bị bỏ. */
function scheduleWorkbook(schedule, holes = {}, data = {}) {
  const dated = schedule.filter(r => r.date);
  const head = v => ({ v, s: 1 }), text = v => ({ v, s: 2 }), mid = v => ({ v, s: 3 });
  const rows = [
    // Năm phải nằm ở dòng này: 'Nhập Excel' tìm năm ở dòng tiêu đề hoặc phía trên.
    [null, null, null, null, null, { v: 'Lịch khảo sát' }, { v: Number(dated[0]?.date.slice(0, 4)) || new Date().getFullYear() }],
    ['N.THU', 'N.KÝ', 'STT', 'NGÀY', 'THÁNG', 'ĐỐI TƯỢNG KIỂM TRA / THÀNH PHẦN NGHIỆM THU', 'KL THỰC HIỆN'].map(head),
    ...dated.map((r, i) => [mid(r.nt ? 'x' : ''), mid(r.nk ? 'x' : ''), mid(i + 1), mid(Number(r.date.slice(8))),
      mid(Number(r.date.slice(5, 7))), text(r.content), text(r.qty)]),
  ];
  const sheets = [{ name: 'Sheet1', rows, widths: [8, 8, 6, 8, 9, 90, 28] }];
  const num = v => parseNum(String(v)) ?? v;
  for (const [key, layers] of Object.entries(holes)) {
    sheets.push({
      name: `Bảng ${key}`.slice(0, 31),
      widths: [3, 9, 9, 9, 60, 18, 14, 14],
      rows: [
        data.times?.[key] ? [null, { v: 'Giờ lấp' }, { v: data.times[key] }] : [],
        [null, ...['Lần thứ', 'Độ sâu (m)', '', 'Địa tầng (lớp)', 'Vật liệu lấp', 'Bề dày lấp (m)', 'Ghi chú'].map(head)],
        [null, ...['', 'Từ', 'Đến', '', '', '', ''].map(head)],
        ...layers.map(l => [null, mid(l.no), mid(num(l.from)), mid(num(l.to)), text(l.layer), text(l.material), mid(num(l.thick)), text(l.note)]),
      ],
    });
  }
  return workbookBlob([...sheets, ...dataSheetRows(data)]);
}
