# AGENTS.md — Hồ sơ khảo sát

Tài liệu cho trợ lý lập trình làm việc trong thư mục này. Khảo sát ngày 30/11/2026 từ commit `18b99dc`,
đã cập nhật theo hai đợt sửa lỗi cùng ngày (commit `9401c1f`, `4029bf3`; ngắt trang chữ ký: `8a1e1dc`; địa chất: `5f4cd9a`; bố cục thư mục: `f912b4f`; tách khỏi dự án: `7c15e03`; giữ bản sửa + Cần xem lại: `fcc1a15`; tổng hợp, xuất Excel, điện thoại: `1981101`). Số dòng ghi trong tài liệu có thể lệch sau khi sửa mã.

## 1. Dự án là gì

Web một trang, chạy hoàn toàn trong trình duyệt, cho hai loại hồ sơ **địa hình** và **địa chất** (nút chuyển
ở đầu trang; mục 9a). Tạo **nhật ký khảo sát** và **biên bản nghiệm thu**
(`.docx`) từ lịch công việc (Excel hoặc nhập tay). Dữ liệu được thế vào chỗ **tô vàng** của file Word
mẫu, giữ nguyên định dạng. Giao diện và nội dung hoàn toàn bằng tiếng Việt.

- Không có backend, không thư viện ngoài, không `package.json`, không framework, không test tự động.
- Repo công khai: `github.com/DatTwenty3/ho_so_khao_sat`, nhánh `main`.
- GitHub Pages (deploy từ `main`, thư mục gốc): https://dattwenty3.github.io/ho_so_khao_sat/
  Push lên `main` là đổi trang đang chạy.

## 2. Quy tắc bắt buộc

1. **Repo này công khai.** Chỉ được chứa dữ liệu giả. Tên người, công ty, số hợp đồng, tên công trình,
   lịch thật không được xuất hiện ở bất kỳ file nào được commit, kể cả file này, `CLAUDE.md`, nội dung
   trong `.docx`/`.xlsx` và chuỗi base64 trong `index.html`.
2. Không `git add -f` file đang bị `.gitignore`. Trước mỗi lần push, quét file sẽ commit (giải nén cả
   `.docx`, `.xlsx`, giải mã `const ASSETS` trong `index.html`).
3. Không sửa tay `index.html` và `ho-so-khao-sat.html`: đó là file sinh ra. Sửa trong `src/` rồi
   `python build.py`, commit `index.html` cùng với `src/`.
4. Không bịa hoặc tự "sửa cho đúng" số liệu khảo sát. Thấy nghi vấn thì báo người dùng.
5. Chỉ commit/push khi người dùng yêu cầu.
6. Yêu cầu giao diện người dùng đã chốt:
   - Mở trang lên phải **trống** (phiên tự lưu chỉ được mời mở lại bằng nút).
   - "Bỏ tô vàng trong file xuất" **bật sẵn** mỗi lần mở trang.
   - Dùng **icon SVG** (`<symbol id="i-…">`), không dùng emoji.
7. Sau khi đổi logic xuất file, đối chiếu đầu ra với đầu vào (số file, khối lượng cộng dồn, ngày, số
   hồ sơ) rồi mới báo xong.

## 3. Cấu trúc

```
src/index.html   HTML + CSS + bộ icon SVG; có 3 dấu chèn /*__ASSETS__*/ /*__CORE__*/ /*__APP__*/
src/core.js      ZIP, đọc xlsx, suy ra hồ sơ, thế dữ liệu vào docx (≈455 dòng)
src/info.js      "Thông tin chung": đọc từ mẫu và thế lại theo nhãn đứng trước (≈160 dòng)
src/geo.js       Địa chất: hố khoan, bảng lấp, danh sách biên bản, thế vào mẫu địa chất (≈320 dòng)
src/geo-nt.js    Địa chất: 7 biên bản chung (NT) và 5 sheet dữ liệu đi kèm lịch (≈480 dòng)
src/extra.js     Bìa và trang thông tin chung theo "Thông tin chung", tổng hợp khối lượng, ghi xlsx (≈230 dòng)
src/app.js       Giao diện, trạng thái, lưu trữ, sự kiện (≈1100 dòng)
build.py         Ghép src/ + mẫu (base64) thành HTML đơn
mau/             Mẫu và lịch GIẢ (commit): nhat-ky.docx, bien-ban-nghiem-thu.docx, lich-mau.xlsx,
                 dc-{nhat-ky,bien-ban,bien-ban-nt,bia,thong-tin-chung}.docx, lich-mau-dia-chat.xlsx
index.html       Bản công khai (sinh ra, commit)
ho-so-khao-sat.html  Bản dùng trên máy (sinh ra, bị ignore)
Mo-web.bat       Build rồi mở server http://127.0.0.1:8765
README.md        Giới thiệu ngắn cho repo công khai
```

Công cụ và dữ liệu dự án **tách riêng** (người dùng chốt 30/11/2026): repo này nằm cạnh các thư mục dự án.

```
../web-app/                      repo này
../<dự án>/Mẫu web/              mẫu THẬT: nhat-ky.docx, bien-ban-nghiem-thu.docx, dc-*.docx
../<dự án>/1. Hồ sơ gốc/Địa hình/    3. BIÊN BẢN…docx, 4. NHAT KY.doc, 5. NHAT KY KS.xlsx
../<dự án>/1. Hồ sơ gốc/Địa chất/    1→5: bìa, thông tin chung, biên bản, nhật ký, 5. NHAT KY KSDC.xlsx
../<dự án>/2. Hồ sơ xuất/<loại>/     bộ hồ sơ giao cho người dùng (zip)
../<dự án>/3. Lưu trữ/               bản cũ, bản xuất thử
```

Xuất hồ sơ cho người dùng thì đặt vào `<dự án>/2. Hồ sơ xuất/`. Không để mẫu thật hay file xuất từ mẫu thật
trong repo.

**Giới hạn khi dùng cho dự án khác:** hố khoan phải ghi `… (Cầu số n)`; tên công việc biên bản `NTTP` viết sẵn
trong `drillItems`; mẫu phải cùng bố cục và nhãn (mục 8, 9a). Bản trên máy lưu phiên riêng theo tên dự án
(`storeKey`); phiên lưu từ trước được chuyển **một lần** cho dự án mở đầu tiên (`hoso-khaosat-moved`). Bản công
khai không biết dự án nào, nên dùng chung một phiên.

Mẫu thật địa chất trong `Mẫu web/` là bản `.docx` (nhật ký và
thông tin chung gốc là `.doc`, đã chuyển bằng Word). Thêm file mẫu mới vào `mau/` thì phải thêm dòng
`!mau/…` trong `.gitignore`. Bản giả địa chất được tạo bằng cách giữ bố cục, thay hết chữ và số, bỏ
`docProps`, `customXml`, `settings.xml.rels` (mẫu thật có đường dẫn máy chứa tên người).

## 4. Lệnh

```powershell
python build.py
```

```powershell
python build.py "..\du an 911"
```

```powershell
.\Mo-web.bat
```

```powershell
node --check src/core.js; node --check src/info.js; node --check src/geo.js; node --check src/geo-nt.js; node --check src/extra.js; node --check src/app.js
```

- `build.py` chỉ dùng thư viện chuẩn. Luôn tạo `index.html`; tạo thêm `ho-so-khao-sat.html` khi dự án có đủ
  6 mẫu trong `Mẫu web/` và hai lịch thật. Không truyền thư mục dự án thì lấy thư mục duy nhất cạnh repo có
  `Mẫu web`; có nhiều dự án thì dùng lại dự án của lần đóng gói trước, chưa có thì phải chỉ rõ (kéo thả thư mục dự án lên `Mo-web.bat`). Thiếu file thì in ra
  danh sách và giữ nguyên bản cũ.
- `Mo-web.bat`: nếu cổng 8765 đang được nghe thì chỉ mở trình duyệt, **không build lại** (trừ khi kéo thả
  thư mục dự án lên). Muốn nhận mã
  mới phải đóng cửa sổ server cũ (hoặc tự chạy `python build.py` rồi tải lại trang). Đặt biến
  `NO_BROWSER` để không tự mở trình duyệt.
- Git đang bật `core.autocrlf=true`; trong thư mục làm việc có file CRLF, có file LF. Đừng đổi kiểu
  xuống dòng hàng loạt.

## 5. Kiến trúc

Sáu file JS **không phải module**: được ghép vào hai thẻ `<script>` (`core.js` + `info.js` + `geo.js` + `geo-nt.js` + `extra.js`,
rồi `app.js`)
và dùng chung biến toàn cục. Tên hàm phải không trùng. `build.py` thay mỗi dấu chèn đúng một lần.

```
.xlsx ─ readXlsx ─ scheduleFromSheet ─┐
.json (đã lưu) ───────────────────────┼─> state.schedule
nhập tay ─────────────────────────────┘
        │
        ├─ nk=true ─> fillDiaryXml  (từng ngày: dayItems)
        └─ nt=true ─> suggestRecord ─ (bản sửa tay state.edits) ─> fillRecordXml
                          │
        render = fill ─> applyInfo (state.info) ─> stripHighlight
                          │
        buildDoc / buildMerged ─> zip ─> tải xuống
```

Yêu cầu trình duyệt: `DecompressionStream('deflate-raw')`, `structuredClone`, cờ regex `d`,
`DOMParser`. CSS dùng `field-sizing: content` (trình duyệt không hỗ trợ thì ô chữ không tự giãn).

### Hàm chính

| Việc | Hàm | File |
|---|---|---|
| Giải nén / nén ZIP (ghi không nén, không hỗ trợ ZIP64) | `unzip`, `zip`, `crc32` | core.js |
| Đọc Excel (lịch ở **sheet đầu tiên**) | `readSheets`, `readXlsx`, `scheduleFromSheet` | core.js |
| Phân tích nội dung/khối lượng | `lines`, `isAccept`, `baseName`, `keyOf`, `qtyMismatch`, `dayItems`, `parseNum`, `totals`, `fmtNum` | core.js |
| Đánh số hồ sơ | `docNo` | core.js |
| Địa chất | `holeOf`, `geoQty`, `holeTotals`, `holeSheets`, `geoRefs`, `geoSuggest`, `keepBlock`, `GEO_FILL` | geo.js |
| Chuyển loại hồ sơ | `MODES`, `setMode`, `recordRefs`, `record`, `makeRecord` | app.js |
| Đề xuất biên bản | `suggestRecord` | core.js |
| Thế vào mẫu | `fillDiaryXml`, `fillRecordXml`, `fillPara`, `fillRows`, `fillBlock`, `replaceAcross`, `fixYear` | core.js |
| Xuất | `render`, `buildDoc`, `buildMerged` | core.js |
| Thông tin chung | `readDefaults`, `readInfoXml`, `applyInfo` | info.js |
| Vẽ giao diện | `show`, `renderInfo`, `renderSchedule`, `renderRecords`, `renderEditor`, `renderDiaries` | app.js |
| Nạp/lưu | `load`, `openFile`, `dataError`, `loadSample`, `persist`, `record`, `editKey`, `withIds` | app.js |
| Cảnh báo dòng lịch | `dateWarning`, `qtyWarning` | app.js |
| Giữ bản sửa khi nhập lại | `loadSchedule(…, carry)`, `carryEdits`, `merge`, `refsOf`, `suggestOf` | app.js |
| Cần xem lại | `issues`, `renderIssues`, `openIssue`, `showRow` | app.js |
| Bìa, trang thông tin chung | `buildExtra`, `fillExtraXml`, `peopleChanges` | extra.js |
| Tổng hợp | `workSummary`, `holeSummary`, `renderSummary` | extra.js, app.js |
| Xuất Excel | `scheduleWorkbook`, `exportExcel` | extra.js, app.js |
| Giờ lấp một bảng | `renderTimes` | app.js |

## 6. Dữ liệu và trạng thái

```js
state = {
  schedule: [{ id: 'mã riêng', nt: bool, nk: bool, date: 'YYYY-MM-DD', content: '- …\n- …', qty: '30 điểm\n…' }],
  edits:    { [id dòng]: biênBảnSửaTay },   // địa chất: 'id|loại|hố'
  conflicts: { [khoá biên bản]: ['layers', …] },  // ô mà cả người dùng lẫn Excel mới cùng đổi
  sheets:   { teams, machines, lab, points, works, times },  // địa chất: 5 sheet dữ liệu + giờ lấp theo hố; có thể thiếu
  info:     { /* chỉ những trường khác mẫu */ },
  convert: true,        // quy đổi m→100m, ha→100ha
  noHighlight: true,
  dirty: false,         // có dữ liệu người dùng tự sửa -> hỏi trước khi thay
  savedAt: null,
}
biênBản = { number, numberEdited, date, start, end, subjects, group, items:[{name,unit,qty}], conclusions, warnings }
```

- `localStorage` khoá `hoso-khaosat-v1` (địa hình), `hoso-khaosat-dc-v1` (địa chất), bản trên máy thêm
  `|<tên dự án>`; `hoso-khaosat-mode`, `hoso-khaosat-compact`. Chỉ lưu khi lịch có dòng. Đổi cấu trúc `state` thì phải đọc
  được dữ liệu cũ (ví dụ `record()` coi `number: '02'` không có `numberEdited` là số mặc định).
- Nút "Lưu bản làm việc" xuất toàn bộ `state` (kèm `mode`, `project`) ra `du-lieu-khao-sat.json` (chứa thông tin thật; `*.json` bị ignore).
- File `.json` và phiên trong `localStorage` phải qua `dataError` trước khi nạp: sai thì từ chối, giữ
  nguyên dữ liệu đang làm. Thêm trường bắt buộc vào `state` thì cập nhật `dataError`, nhưng không được
  loại file đã lưu từ trước.
- Biên bản sửa tay gắn với `id` của dòng. `load` gọi `withIds` để cấp mã và chuyển bản lưu cũ (khoá
  `date|content`, dòng chưa có `id`); hai dòng cũ trùng khoá thì mỗi dòng nhận một bản sao. Mọi chỗ tạo
  dòng mới ngoài `load` phải gán `newId()`.
- `noHighlight` không lấy theo dữ liệu đã lưu. Mẫu Word người dùng đổi chỉ tồn tại trong lần mở trang.
- Nhập Excel khác thì giữ `info`; "Tải dữ liệu mẫu" (bản công khai) thì xoá `info`.
- **Nhập lại Excel giữ biên bản sửa tay** (`carryEdits`): ghép biên bản theo loại + hố + ngày/nội dung, rồi
  trộn 3 phía từng ô. Ô không sửa lấy theo Excel mới; cả hai cùng đổi thì giữ bản sửa tay, ghi vào
  `conflicts`. Không ghép được thì bỏ và báo số lượng (có nút "Hoàn tác"). Bảng lịch sửa trên web không
  được giữ. Thêm trường mới vào biên bản thì thêm tên vào `FIELD_NAMES`.
- Bản trên máy (`ASSETS.project` do `build.py` thêm): nút mẫu đổi thành "Mở lịch dự án" và xử lý như nhập
  lại Excel thật (giữ bản sửa và `info`).

## 7. Quy tắc nghiệp vụ

**Excel lịch.** Dòng tiêu đề phải có ô đúng bằng `N.THU`. Cột cần có: `N.THU`, `N.KÝ`, `NGÀY`, `THÁNG`,
cột bắt đầu bằng `ĐỐI TƯỢNG`, cột bắt đầu bằng `KL`. Ô đánh dấu: khác rỗng là có. Năm = số nguyên
2000–2100 đầu tiên ở dòng tiêu đề hoặc phía trên (không có thì lấy năm hiện tại). Dòng thiếu ngày hoặc
tháng, hoặc cả hai ô đều không phải số, bị bỏ qua. Ngày không tồn tại thì **từ chối cả file** và báo
dòng sai. Tháng lùi hơn 6 so với dòng trước (12 → 1) thì tăng năm, và trang nhắc kiểm tra khi lịch kéo
qua nhiều năm; lùi ít hơn được coi là xếp lộn thứ tự, giữ nguyên năm. Cột STT của Excel không được dùng.

**Cảnh báo (chỉ nhắc, không tự sửa số liệu).** Trong bảng lịch: `Sớm hơn dòng trên` (ngày lùi) và
`Lệch số dòng công việc` (`qtyMismatch`: có khối lượng nhưng số dòng không bằng tổng số công việc, cũng
không bằng số công việc không phải "Nghiệm thu"). Lệch khối lượng còn hiện ở thẻ nhật ký và ở biên bản
cộng dồn từ dòng đó.

**Nội dung.** Mỗi công việc một dòng (bỏ `-`, `+`, `•` đầu dòng). Dòng bắt đầu bằng `Nghiệm thu ` là
dòng nghiệm thu. Tên công việc bị cắt tại dấu `:` đầu tiên (phần sau thường là "Đoạn n"). `thuỷ` và
`thủy` coi là một.

**Ghép khối lượng.** Số dòng khối lượng bằng số dòng công việc thì ghép 1-1. Lệch số thì ghép lần lượt
vào các dòng không phải "Nghiệm thu"; dòng khối lượng dư dồn vào công việc cuối (`1; 2`, `m; km`).

**Số.** `1,5` và `1.5` là một phẩy năm; `1.000` là một nghìn. Đầu ra dùng dấu phẩy, tối đa 4 số lẻ;
đơn vị bắt đầu bằng `100` giữ ít nhất 2 số lẻ.

**Số hồ sơ.** Đếm từ trên xuống số dòng có đánh dấu cột đó (nhật ký và nghiệm thu đếm riêng), 2 chữ số.
Đếm theo **thứ tự dòng**, không theo ngày. Số biên bản gõ tay được giữ; để trống thì quay về số tự đánh.

**Ngày của biên bản sửa tay.** Đổi ngày của dòng lịch thì `date/start/end` nào đang trùng ngày cũ sẽ đi
theo; ngày người dùng đã chọn khác thì giữ. Ngày để trống trong biên bản lấy theo ngày của dòng
(`record`).

**Đề xuất biên bản** (`suggestRecord`):
- Không có dòng "Nghiệm thu …": lấy nguyên công việc trong ngày, **không** quy đổi đơn vị.
- `Nghiệm thu <công việc>`: cộng dồn công việc cùng tên từ sau lần nghiệm thu trước đến dòng này; cảnh
  báo nếu đã nghiệm thu trước đó hoặc có nhiều đơn vị.
- `Nghiệm thu hoàn thành …`: cộng dồn tất cả từ đầu lịch đến dòng này.
- Quy đổi (nếu bật) chỉ áp cho `m` → `100m`, `ha` → `100ha`.
- Tên nhóm mặc định `Khảo sát phần tuyến`; để trống thì bỏ dòng nhóm trong bảng.

**Dòng loại mẫu.** Bảng khối lượng của `NTTP` và biên bản hoàn thành có hai dòng con dưới "Số mẫu đất…":
`- Mẫu nguyên dạng`, `- Mẫu không nguyên dạng` (`sub: true`, cột TT để trống; `itemNos` đánh số bỏ qua dòng con). Số lấy như
biên bản LMVL (`sampleKinds`); biên bản hoàn thành cộng theo từng hố (`allSampleKinds`) và cảnh báo nếu khác tổng số mẫu.

**Gộp biên bản** (nút "Gộp thành 1 file" ở tab Biên bản và thẻ "Biên bản để in"): `buildMergedParts` nhận nhiều phần
`{ template, fill, data, opt }` (lấy từ `recordPart`, dùng chung với `makeRecord`), theo thứ tự `recordRefs`, mỗi phần sang
trang mới. Phần dùng mẫu khác mẫu đầu (biên bản NT địa chất mượn mẫu địa hình): kiểu (style) khác định nghĩa được chép sang
với mã `<id>M<n>`, kể cả `basedOn/next/link`. Không xử lý hình, đánh số, header/footer trong thân mẫu (hiện các mẫu không có)
và lấy khổ giấy của mẫu đầu. `buildMerged` (nhật ký) gọi lại hàm này, đầu ra giữ nguyên từng byte.

**Giờ lấp** (`fillBackfillXml`): ghi đè cả phần đuôi đoạn sau chữ "lấp hố khoan", kể cả chữ không tô vàng, để mẫu có sẵn giờ
cũ ngoài vùng tô vàng không bị in hai lần giờ.

**Tên file xuất.** `NK {số} {YYYY-MM-DD}.docx`, `BBNT {số} {ngày lập}.docx` (trùng thì thêm `(2)`);
`ho-so-khao-sat.zip` gồm thư mục `Nhật ký/` và `Biên bản nghiệm thu/`; bản gộp `Nhat ky khao sat.docx`
(mỗi ngày một trang mới; nếu mẫu có `titlePg` thì bỏ chân trang mặc định).

## 8. Hợp đồng với file mẫu Word

Đổi chữ nhãn hoặc bố cục trong mẫu là **mất chỗ thế**. Chỉ xử lý `word/document.xml` (header/footer
giữ nguyên). Đoạn và bảng được tìm ở **cấp trực tiếp của body**.

**Nhật ký** (`fillDiaryXml`)
- Đoạn chứa `Thời gian` và có tô vàng → ngày `dd/mm/yyyy`.
- Bảng chứa `Nội dung công việc`: dòng đầu là tiêu đề; dòng **cuối** làm khuôn, các dòng sau tiêu đề bị
  thay hết.

**Biên bản** (`fillRecordXml`)
- Đoạn tô vàng **đầu tiên** → `ngày dd tháng mm năm` (ngày lập); năm phía sau vùng tô chỉ sửa khi khác.
- Các đoạn tô vàng **liền sau** đoạn `Đối tượng kiểm tra` → danh sách đối tượng.
- Đoạn `Bắt đầu` và `Kết thúc` có tô vàng.
- **Mọi** đoạn tô vàng nằm sau bảng khối lượng → bị coi là kết luận.
- Đoạn `BIÊN BẢN SỐ nn/NT` → số biên bản (không cần tô vàng; thiếu thì bỏ qua không báo).
- Bảng khối lượng: dòng 2 là nhóm, dòng 3 là khuôn công việc.
- **Bảng cuối** của body là bảng chữ ký. `keepSignature` đặt `keepNext` cho 2 đoạn có chữ ngay trước nó
  (cùng các đoạn trống xen giữa) và `cantSplit` cho dòng bảng, để chữ ký không đứng một mình một trang.
  Biên bản vừa trang thì trình bày không đổi.

**Kiểm tra trình bày** cần mở bằng Word (máy này có Word, chưa có LibreOffice): xuất PDF bằng COM
(`Documents.Open` chỉ đọc, `ExportAsFixedFormat`) trên **bản sao có tên không dấu** trong thư mục tạm, chạy ở
tiến trình con có giới hạn thời gian, đóng bằng `$word.Quit()`. Khi người dùng đang mở Word, bước xuất PDF bị
treo (cả với file gốc): lúc đó chỉ mở, đếm trang và đọc chữ. **Chỉ tắt tiến trình Word do mình khởi chạy** (so
danh sách PID trước/sau). File xuất từ mẫu thật phải để ngoài repo.

Chạy chữ tô vàng đầu tiên nhận toàn bộ giá trị (mang định dạng của nó), các chạy tô vàng còn lại bị xoá.

**Thông tin chung** (`info.js`, neo theo nhãn)
- Nhật ký: `Bước lập …)`, `Công trình:`, `Địa điểm xây dựng:`, `Thời tiết:`, `Nhân lực:`, `Thiết bị:`,
  `NHẬN XÉT:`, bảng chứa `Các vấn đề vướng mắc` (dòng 2).
- Biên bản: `<nơi>, ngày`, `Nhà thầu giám sát khảo sát:`, `Nhà thầu khảo sát:`,
  `Hợp đồng số … ngày … ký kết giữa … và … về việc … thuộc dự án …`, `DỰ ÁN:` (in hoa).
- Bảng thành viên nằm ngay sau đoạn nhãn công ty; mỗi dòng `- Ông|Bà: Tên` | `Chức vụ: …`. Xoá hết
  người thì bỏ cả bảng.
- Bảng chữ ký là **bảng cuối** của body, dòng đầu; ô có chữ `GSKS`/`giám sát` là bên giám sát; đoạn có
  chữ cuối cùng trong ô là tên người ký.
- Trong `INFO_TEXT`, các trường cùng một đoạn phải xếp **từ cuối đoạn lên đầu**.
- `textOf` chuẩn hoá NFC nhưng `replaceAcross` dò trên chữ gốc: mẫu gõ Unicode tổ hợp (NFD) có thể bị bỏ
  qua im lặng (suy từ mã, chưa thử).

## 9. Giao diện

Màn hình trống (kéo thả `.xlsx`/`.json`, dữ liệu mẫu, nhập tay) và 7 tab: `tt` Thông tin chung, `lich`
Lịch công việc, `bb` Biên bản, `nk` Nhật ký, `th` Tổng hợp, `soat` Cần xem lại, `xuat` Xuất file & mẫu.
"Xoá dữ liệu" nằm trong menu "⋯". Bảng lịch có dạng "Gọn". Dưới 600px: nút đầu trang chỉ còn biểu tượng
(chữ trong `.lbl`, luôn đặt `title`), bảng lịch thành thẻ. Chữ phải đạt tương phản 4,5 trên nền của nó. Cảnh báo
mới phải đi vào `issues()` (hoặc `warnings` của biên bản) để hiện ở tab `soat`. Hàng tab phải nằm một dòng ở
mọi cỡ từ 700px trở lên (có quy tắc thu gọn dưới 1100px và 900px). DOM dựng bằng hàm
`el()` với `textContent`/`value` — giữ cách này, không dùng `innerHTML` cho dữ liệu người dùng. Thanh
công cụ và tiêu đề bảng neo theo biến CSS `--head`, `--bar` (`syncOffsets`). Điểm ngắt: 1100, 900, 820, 600px.

## 9a. Khảo sát địa chất

**Lịch.** Cùng cột như địa hình. Cột khối lượng ghi mỗi chỉ tiêu một dòng, **chung cho cả ngày**:
`Số mét khoan: 30m`, `Số mẫu đất: 15 mẫu`, `Thí nghiệm VST: 7 lần`, `Thí nghiệm SPT: 8 lần`. Khối lượng được
gán cho hố có dòng `… khoan khảo sát hố khoan …` trong ngày. Ngày khoan nhiều hố thì chia khối lượng bằng dòng
nhóm `* Cầu số n` (chỉ tiêu bên dưới thuộc hố của cầu đó; `qtyHole`); không chia được (0 hố, hoặc 2 hố cùng cầu) thì
cảnh báo, không tự chia. Một câu có thể ghi nhiều hố (`mố M2 (Cầu số 1), M1 (Cầu số 2)`; `holesOf`, hố không ghi
mố/trụ suy theo chữ M/T). Số mẫu kèm `(12 nguyên dạng, 3 không nguyên dạng)` hoặc `10 mẫu nguyên dạng` được tách;
biên bản LMVL lấy số này khi **mọi** dòng mẫu của hố đều ghi rõ, không thì quay về quy tắc VST/SPT kèm cảnh báo.
Hố nhận dạng bằng `mố|trụ <mã> (Cầu số <n>)` → khoá `<mã>-CS<n>`. Sheet `Bảng <khoá>` là bảng lấp
(cột `Lần thứ`, `Độ sâu` Từ/Đến — số hoặc chữ như `'64.0'`, âm hay dương đều được —, `(Tên) địa tầng`, `Vật liệu lấp`, `Bề dày lấp`, `Ghi chú`; dòng nối ngay dưới
gộp vào lớp trên).

**Nhật ký.** Các dòng công việc, rồi mỗi chỉ tiêu khối lượng một dòng riêng (người dùng đã chốt). Từ mục
III đến chữ ký đặt `keepNext`.

**Biên bản** (người dùng đã chốt):
- Dòng nghiệm thu có hố khoan tách theo từng dòng `Nghiệm thu …`: chứa `lấp` → `NTLLK`; `chiều dài khoan` →
  `NTTP`; `mẫu` → `LMVL`.
- Ngày N.THU khác nhận ra loại (`ntKind`) → một trong 7 biên bản `NT_KINDS` (xem dưới). Không nhận ra → `NT` chung, dùng **mẫu biên bản địa hình** (`MODES.dh.builtin.bb`) với toàn
  bộ thông tin chung đọc từ mẫu địa chất; đổi "Nhật ký khảo sát địa hình" thành "địa chất". Đối tượng là các
  dòng `Kiểm tra…`; "hoàn thành" thì cộng dồn mọi hố.
- Số đánh **riêng theo từng loại**.
- Mẫu **nguyên dạng = số lần VST**, **không nguyên dạng = số lần SPT**; cảnh báo nếu tổng khác số mẫu.
- Giờ lấp hố lấy từ ô `Giờ lấp` của sheet bảng lấp; không có mà để trống thì in `…… giờ …… phút`.
- Cảnh báo bảng lấp: bề dày khác `Đến − Từ`; độ sâu khác tổng mét khoan.

**Bảy biên bản chung** (`geo-nt.js`, khoá `<id>|NT|<loại>`, đánh số chung `/NT` liên tục): `NS` nhân sự máy móc, `PTN` phòng thí
nghiệm, `TD` tọa độ, `HT` hoàn thành ngoài hiện trường, `BG` bàn giao mẫu, `TN` thí nghiệm trong phòng, `KL` khối lượng hoàn
thành. Thứ tự này cũng là thứ tự trong một ngày. Dòng lịch `- Biên bản: …` chỉ tạo biên bản, không ghi vào nhật ký. Mẫu
`mau/dc-bien-ban-nt.docx` (7 khối, nhận bằng tiêu đề) dùng cho mọi dự án vì toàn bộ thông tin chung được thế vào; dự án có thể
đặt bản riêng trong `Mẫu web/`. Cột bảng khai báo một chỗ ở `NT_TABLES` (trang sửa và hàm điền dùng chung).

**Sheet dữ liệu** (tên sheet cố định, bố cục như `mau/lich-mau-dia-chat.xlsx`): `Nhân sự`, `Máy móc`, `Phòng TN`, `Tọa độ`,
`Khối lượng HĐ`. Cột "Lấy từ lịch" nhận `Khoan trên cạn 0-60m`, `Khoan dưới nước 0-100m`, `Thuyền` (số ngày khoan dưới nước), `SPT`,
`VST`; cột "Thực hiện" có số thì lấy số đó và cảnh báo nếu lệch lịch. Nghiệm thu = số nhỏ hơn giữa hợp đồng và thực hiện. Sheet
`Bảng <khoá>` có thể ghi ô `Giờ lấp` ở dòng trên cùng. Thiếu sheet thì bảng trống kèm cảnh báo, không tự điền.

**Nhật ký địa chất.** `diaryLines`: tách câu khoan nhiều hố, ghi "Đội n" theo sheet `Nhân sự`, gộp hai dòng nghiệm thu cùng hố.
Sau ngày khoan cuối (`labFrom`) dùng nhân lực, thiết bị phòng thí nghiệm. `PLAIN_WORDS` viết đủ chữ tắt khi xuất, không sửa lịch.

**Xuất 4 phần** (`buildParts`): bìa, thông tin chung, biên bản gộp, nhật ký gộp. Dự án không có mẫu và lịch địa hình thì
`ASSETS.only = 'dc'`, trang ẩn nút chuyển loại.

**Trên cạn / dưới nước.** Dòng khoan có chữ `dưới nước` thì hố đó khoan dưới nước (`drilled` gắn `water`). Biên bản
`NTTP` ghi "… lấy mẫu ở dưới nước"; biên bản hoàn thành tách mét khoan thành hai dòng trên cạn / dưới nước khi có cả hai.

**Cảnh báo chỉ đúng ô.** `sheetRows` gắn số dòng Excel vào khoá ẩn `'#'`; `scheduleFromSheet` lưu `row.src = { row, nt, nk,
content, qty }` (chữ cột), bảng lấp lưu `layer.cells = { from, to, thick }`. Cảnh báo địa chất (`geoRowProblems`,
`geoSuggest`, `geoHoleProblems`) viết dạng "<ô/sheet>, <ngày>: sai gì. Cách sửa: …"; tab Cần xem lại tách phần
"Cách sửa:" thành dòng riêng (`issueText`). Dòng thêm trên web không có `src` thì ghi "cột …". Thêm cảnh báo mới thì giữ
cách viết này. Có dòng "Nghiệm thu …" mà N.THU trống cũng được nhắc (cả hai loại hồ sơ).

**Mẫu.** Một file biên bản chứa 3 biên bản cách nhau bằng ngắt trang; `keepBlock` giữ đúng khối theo
`/LMVL`, `/NTTP`, `/NTLLK`. Tên công việc trong bảng `NTTP` được ghi bằng Unicode từ `drillItems` (mẫu gốc
gõ mã VNI nên hiện sai chữ).

**Bìa và trang thông tin chung** (`extra.js`): chỉ thay trường người dùng đã sửa (không sửa thì chép nguyên
byte). Neo theo nhãn `Dự án:`, `Địa điểm:`, `Bước:`, `Chủ đầu tư:`, `Nhà thầu giám sát khảo sát:`,
`Hợp đồng số`, `<nơi>, THÁNG`; tên công ty và chủ đầu tư còn dò theo từng ô (khối chữ ký). Đổi tên/chức vụ
người trong danh sách thì thay theo; **thêm/bớt người không tự chèn được** (có mục trong "Cần xem lại").
Đổi người ký biên bản không đụng hai file này. Không đổi: địa chỉ, điện thoại công ty ở bìa, "Thời gian thực
hiện", tháng ở bìa, người của chủ đầu tư.

**Xuất Excel** ghi lịch + bảng lấp theo đúng bố cục mà `scheduleFromSheet`/`holeSheets` đọc; không ghi chỗ sửa
trong biên bản. Đổi bộ đọc thì đổi bộ ghi.

## 10. Cách kiểm tra (không có test tự động)

Build, phục vụ qua `127.0.0.1`, mở `index.html`, bấm "Tải dữ liệu mẫu", rồi chạy trong console (không
tải file về):

```js
const files = await buildAll();
let hl = 0, bad = 0;
for (const u8 of files.values()) {
  const d = parseXml((await unzip(u8.slice().buffer)).get('word/document.xml'));
  hl += d.getElementsByTagNameNS(W, 'highlight').length;
  bad += d.getElementsByTagName('parsererror').length;
}
({ soFile: files.size, hl, bad });   // mẫu giả: 18, 0, 0
```

Khi đổi nhiều chỗ, viết một kịch bản chạy trong trang (qua server cục bộ) bấm các nút thật, chặn `download` và
`confirm`. Trang thử không có tiêu điểm hệ thống nên `:focus` không khớp: kiểm tra kiểu focus bằng cú bấm thật.

Lịch mẫu giả: 12 ngày → 12 nhật ký, 6 biên bản; biên bản số 06 cộng dồn `40 điểm`, `7,5 km`,
`0,225 100ha`, `60,00 100m`.

Lịch mẫu địa chất: 7 ngày, 2 hố → zip 22 file (7 nhật ký, 13 biên bản, bìa, thông tin chung); `HT`
cộng dồn `45 m / 23 mẫu / 16 SPT / 7 VST`, `KL` nghiệm thu SPT 15 (hợp đồng 15, thực hiện 16). Đoạn mã trên chạy được cho địa chất (bỏ 2 file chép nguyên vẫn không lỗi).
Sau khi sửa phần chung, so `word/document.xml` của bộ địa hình trước và sau: phải giống hệt nếu không cố ý đổi.

Lưu ý khi thử: hộp `confirm()` hiện ra nếu phiên trước có dữ liệu tự sửa; `localStorage` theo từng cổng,
dùng cổng khác 8765 để không đụng dữ liệu người dùng. Trình duyệt có thể giữ bản HTML cũ trong bộ nhớ
đệm sau khi build: thêm `?v=2` vào địa chỉ (hoặc Ctrl+F5) rồi mới thử.

## 11. Lỗi và hạn chế đã biết (chưa sửa)

Sáu lỗi tái hiện khi khảo sát ngày 30/11/2026 đã sửa cùng ngày. Còn lại:

- Biên bản đã lưu trước đợt sửa mà ngày đã lệch với ngày dòng thì không tự sửa lại được (không phân biệt
  được với ngày cố ý chọn khác): bấm "Đề xuất lại từ lịch" hoặc sửa ngày trong biên bản.
- Lịch xếp lộn mà tháng lùi hơn 6 (ví dụ dòng tháng 12 ghi muộn sau tháng 1) vẫn bị tính sang năm sau;
  chỉ có lời nhắc "kéo qua các năm" khi nhập.

Suy từ mã, chưa thử:

- `fileNames` không lọc dấu `\` trong số biên bản gõ tay (biểu thức `[\/:*?"<>|]`).
- `insertRow` khi chưa có dòng nào lấy ngày theo UTC: trước 7 giờ sáng (giờ Việt Nam) ra ngày hôm trước.
- `Mo-web.bat` khi server đang chạy luôn mở `ho-so-khao-sat.html`, kể cả máy không có file đó.

Chưa kiểm tra: mở file `.docx` xuất ra bằng Microsoft Word/LibreOffice, kéo thả, đổi mẫu Word qua giao
diện, in ấn, Firefox và Safari.
