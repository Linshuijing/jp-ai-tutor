"""Re-read the reading pages in physical line order. Cache by PDF fingerprint."""

import unicodedata, sys, os, re, hashlib, json
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "D:/JLPT")
sys.path.insert(0, str(root / ".pylibs"))
import pypdfium2 as pdf

torch_bin = Path(sys.prefix) / "Lib/site-packages/torch/lib"
if torch_bin.is_dir():
    os.environ["PATH"] = str(torch_bin) + os.pathsep + os.environ["PATH"]
from rapidocr_onnxruntime import RapidOCR

ocr = RapidOCR(config_path=str(root / ".ocr_models/cfg_v5.yaml"))
out = Path(".private/jlpt")
out.mkdir(parents=True, exist_ok=True)
# Page overrides for unrecognisable headers or early mentions of listening.
ranges = {
    "N2-2016-12": (6, 13),
    "N2-2010-12": (6, 13),
    "N2-2011-07": (6, 14),
    "N2-2011-12": (6, 13),
    "N2-2012-07": (6, 13),
    "N2-2012-12": (6, 13),
    "N2-2014-07": (6, 14),
    "N2-2024-12": (8, 22),
    "N2-2025-07": (9, 22),
    "N2-2025-12": (14, 32),
}


def scan(page):
    bitmap = page.render(scale=1900 / page.get_width())
    res, _ = ocr(bitmap.to_numpy())
    rows = []
    for b, t, c in sorted(res or [], key=lambda z: z[0][0][1]):
        y = (b[0][1] + b[2][1]) / 2
        if not rows or abs(rows[-1][0] - y) > 17:
            rows.append((y, []))
        rows[-1][1].append((int(b[0][0]), t))
    return "\n".join(" ".join(t for _, t in sorted(row)) for _, row in rows)


for x in sorted(
    json.loads(Path("data/jlpt-exams.json").read_text("utf8"))["exams"],
    key=lambda x: (x["level"] == "N1", x["id"]),
):
    id = x["id"]
    path = next(
        (root / (x["level"] + "真题") / str(x["year"]) / id[3:].replace("-", ".")).glob(
            "*.pdf"
        )
    )
    pages = re.split(
        r"<!-- (?:第|Page) .*?-->", unicodedata.normalize("NFKC", x["markdown"])
    )
    if id in ranges:
        start, end = ranges[id]
    else:
        start = next(
            i
            for i, t in enumerate(pages)
            if i > 1
            and re.search("問[題题] *" + ("8" if x["level"] == "N1" else "10"), t)
        )
        end = (
            next(
                i
                for i, t in enumerate(pages)
                if i > len(pages) * 0.5 and re.search("聴解|問題 *1[^0-9]", t)
            )
            - 1
        )
    stamp = hashlib.sha256(path.read_bytes()).hexdigest()
    answer_path = next(path.parent.glob("*/*答案*.pdf")) if x["year"] == 2026 else None
    answer_stamp = (
        hashlib.sha256(answer_path.read_bytes()).hexdigest() if answer_path else None
    )
    file = out / (id + ".scan.json")
    if file.exists():
        prev = json.loads(file.read_text("utf8"))
        if (
            prev.get("answer_stamp") == answer_stamp
            and list(prev["pages"]) == list(map(str, range(start, end + 1)))
            and (id != "N1-2026-07" or "(66)" in prev["key"])
            and prev["stamp"] == stamp
            and (prev.get("pdfium") or sum(map(len, prev["pages"].values())) < 16000)
        ):
            continue
    print(id, flush=True)
    with pdf.PdfDocument(path) as doc:
        data = {str(n): scan(doc[n - 1]) for n in range(start, end + 1)}
        if x["year"] != 2026:
            key = scan(doc[len(doc) - 1])
        else:
            with pdf.PdfDocument(answer_path) as answers:
                key = scan(answers[0])
                if id == "N1-2026-07":
                    key += "\n" + scan(answers[1]).split("聴解")[0]
                    # In this copy the last digit in the second answer row can look like 二.
                    # Recover it only if the independent transcription matches the prefix.
                    if "3 2 二" in key:
                        folder = (
                            root
                            / "N1真题"
                            / "markdown"
                            / str(x["year"])
                            / id[3:].replace("-", ".")
                        )
                        other = next(folder.glob("*/*答案*.md")).read_text("utf8")
                        row = re.search(
                            r"\(49\)[^\n]*\(56\)\s*([1-4](?:\s*[1-4]){7})",
                            unicodedata.normalize("NFKC", other),
                        )
                        if row:
                            digits = " ".join(row[1].split())
                            key = key.replace(digits[:-1] + "二", digits)
    temp = file.with_suffix(".tmp")
    temp.write_text(
        json.dumps(
            dict(
                pdfium=True, answer_stamp=answer_stamp, stamp=stamp, pages=data, key=key
            ),
            ensure_ascii=False,
        ),
        "utf8",
    )
    temp.replace(file)
    print(id, start, end, sum(map(len, data.values())), flush=True)
