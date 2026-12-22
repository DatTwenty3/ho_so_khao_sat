"""Đóng gói mã nguồn + file mẫu thành file HTML chạy offline.

Chạy:  python build.py [thư-mục-dự-án]
- index.html          : bản công khai, chỉ nhúng mẫu và lịch DỮ LIỆU GIẢ trong mau/.
- ho-so-khao-sat.html : bản dùng trên máy (bị .gitignore), nhúng mẫu và lịch thật của một dự án:
                          <dự án>/Mẫu web/                      file mẫu Word
                          <dự án>/1. Hồ sơ gốc/Địa hình/        5. NHAT KY KS.xlsx
                          <dự án>/1. Hồ sơ gốc/Địa chất/        5. NHAT KY KSDC.xlsx
                        Lịch địa chất cũng nhận <dự án>/lich-khao-sat-dia-chat - mau chuan.xlsx (ưu tiên) hoặc
                        <dự án>/lich-khao-sat-dia-chat.xlsx. Dự án không có mẫu và lịch địa hình thì trang chỉ mở phần địa chất.
                        Không chỉ định dự án thì lấy thư mục duy nhất nằm cạnh web app có "Mẫu web".
"""
import base64
import json
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent


def assets(folder, sample, geo_sample):
    return {
        "nk": folder / "nhat-ky.docx",
        "bb": folder / "bien-ban-nghiem-thu.docx",
        "sample": sample,
        # Khảo sát địa chất
        "dcNk": folder / "dc-nhat-ky.docx",
        "dcBb": folder / "dc-bien-ban.docx",
        "dcBbNt": folder / "dc-bien-ban-nt.docx",
        "dcBia": folder / "dc-bia.docx",
        "dcTtc": folder / "dc-thong-tin-chung.docx",
        "dcSample": geo_sample,
    }


PUBLIC = assets(WEB / "mau", WEB / "mau" / "lich-mau.xlsx", WEB / "mau" / "lich-mau-dia-chat.xlsx")
TEMPLATES = "Mẫu web"


def project_assets(project):
    """Mẫu và lịch thật của một dự án (nằm ngoài repo)."""
    source = project / "1. Hồ sơ gốc"
    geo = [project / "lich-khao-sat-dia-chat - mau chuan.xlsx", project / "lich-khao-sat-dia-chat.xlsx",
           source / "Địa chất" / "5. NHAT KY KSDC.xlsx"]
    files = assets(project / TEMPLATES, source / "Địa hình" / "5. NHAT KY KS.xlsx",
                   next((p for p in geo if p.exists()), geo[-1]))
    # Biên bản chung địa chất: mẫu trong repo dùng được cho mọi dự án (trang thế toàn bộ thông tin chung vào).
    if not files["dcBbNt"].exists():
        files["dcBbNt"] = PUBLIC["dcBbNt"]
    # Dự án chỉ có địa chất: phần địa hình bị ẩn, mẫu công khai chỉ để lấp chỗ.
    topo = ("nk", "bb", "sample")
    geo_only = not any(files[k].exists() for k in topo)
    if geo_only:
        files.update({k: PUBLIC[k] for k in topo})
    return files, geo_only


def find_project(arg):
    if arg:
        project = Path(arg).resolve()
        if (project / TEMPLATES).is_dir():
            return project
        print(f'Không phải thư mục dự án (thiếu "{TEMPLATES}"): {project}')
        return None
    found = sorted(p for p in WEB.parent.iterdir() if p != WEB and (p / TEMPLATES).is_dir())
    if len(found) == 1:
        return found[0]
    # Nhiều dự án: dùng lại dự án của lần đóng gói trước (tên nằm trong ho-so-khao-sat.html).
    old = WEB / "ho-so-khao-sat.html"
    if found and old.exists():
        html = old.read_text(encoding="utf-8")
        again = [p for p in found if f'"project": {json.dumps(p.name, ensure_ascii=False)}' in html
                 or f'"project": {json.dumps(p.name)}' in html]
        if len(again) == 1:
            print("Dùng lại dự án lần trước (kéo thả thư mục khác lên Mo-web.bat để đổi).")
            return again[0]
    if found:
        print("Có nhiều dự án, hãy chỉ rõ (hoặc kéo thả thư mục dự án lên Mo-web.bat):")
        for p in found:
            print("  ", p)
    return None


def build(files, name, project=None, only=None):
    data = {k: base64.b64encode(p.read_bytes()).decode("ascii") for k, p in files.items()}
    if project:
        data["project"] = project          # bản trên máy: dữ liệu nhúng là dữ liệu thật của dự án
    if only:
        data["only"] = only                # chỉ mở một loại hồ sơ
    src = WEB / "src"
    html = (src / "index.html").read_text(encoding="utf-8")
    parts = {
        "/*__ASSETS__*/": "const ASSETS = " + json.dumps(data) + ";",
        "/*__CORE__*/": "\n".join((src / n).read_text(encoding="utf-8") for n in ("core.js", "info.js", "geo.js", "geo-nt.js", "extra.js")),
        "/*__APP__*/": (src / "app.js").read_text(encoding="utf-8"),
    }
    for marker, code in parts.items():
        html = html.replace(marker, code, 1)
    out = WEB / name
    out.write_text(html, encoding="utf-8")
    print(f"OK: {out} ({out.stat().st_size // 1024} KB)")


def main():
    sys.stdout.reconfigure(encoding="utf-8")     # tên thư mục tiếng Việt
    build(PUBLIC, "index.html")
    project = find_project(sys.argv[1] if len(sys.argv) > 1 else "")
    if not project:
        print("Chưa tạo ho-so-khao-sat.html (bản cũ, nếu có, giữ nguyên).")
        return
    files, geo_only = project_assets(project)
    missing = [p for p in files.values() if not p.exists()]
    if missing:
        print("Chưa tạo ho-so-khao-sat.html, thiếu:")
        for p in missing:
            print("  ", p)
        return
    print("Dự án:", project)
    build(files, "ho-so-khao-sat.html", project.name, "dc" if geo_only else None)


if __name__ == "__main__":
    main()
