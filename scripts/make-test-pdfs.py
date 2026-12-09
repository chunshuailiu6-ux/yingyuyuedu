"""Generate small PDFs used to test Margin's PDF import.

No third-party dependencies: a minimal PDF writer that lays out text with the
built-in Helvetica font, so the extraction pipeline can be exercised against
single-column (with running heads, page numbers and a hyphenated break),
two-column, and image-only documents.
"""

import sys
from pathlib import Path

PAGE_W, PAGE_H = 612, 792


def esc(text: str) -> str:
    return text.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")


class PDF:
    def __init__(self) -> None:
        self.pages = []

    def add_page(self, stream: str) -> None:
        self.pages.append(stream)

    def build(self) -> bytes:
        objects = {}
        font_id = 3
        page_ids = []
        next_id = 4
        content_ids = []
        for _ in self.pages:
            page_ids.append(next_id)
            content_ids.append(next_id + 1)
            next_id += 2

        objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
        objects[font_id] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"

        for page_id, content_id, stream in zip(page_ids, content_ids, self.pages):
            objects[page_id] = (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] "
                f"/Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {content_id} 0 R >>"
            ).encode()
            data = stream.encode("latin-1")
            objects[content_id] = b"<< /Length %d >>\nstream\n" % len(data) + data + b"\nendstream"

        out = bytearray(b"%PDF-1.4\n")
        offsets = {}
        for obj_id in sorted(objects):
            offsets[obj_id] = len(out)
            out += b"%d 0 obj\n" % obj_id + objects[obj_id] + b"\nendobj\n"

        xref = len(out)
        total = max(objects) + 1
        out += b"xref\n0 %d\n" % total
        out += b"0000000000 65535 f \n"
        for obj_id in range(1, total):
            out += b"%010d 00000 n \n" % offsets.get(obj_id, 0)
        out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (total, xref)
        return bytes(out)


def text_at(x: float, y: float, size: float, text: str) -> str:
    return f"BT /F1 {size} Tf {x} {y} Td ({esc(text)}) Tj ET\n"


def single_column() -> PDF:
    # Exact lines, so hyphenation and paragraph breaks are predictable.
    blocks = [
        ["The Reading Room"],
        [
            "Every reader keeps a private library, even when the shelves are empty.",
            "It is made of sentences that arrived at the right hour, and of the",
            "patience to wait for the next one.",
        ],
        [
            "Reading is a slow technology. It asks for a chair, a lamp, and the",
            "willing-",
            "ness to be detained by a single paragraph while the rest of the day",
            "argues for your attention.",
        ],
        [
            "There is a practical side to this as well. Languages are not learned",
            "from lists; they are learned in context, at the moment a word stops",
            "being a definition and becomes something you have heard another",
            "person mean.",
        ],
        [
            "So keep a pencil near. Mark the sentence that made you pause, and",
            "leave the margin a little more lived-in than you found it.",
        ],
    ]

    pdf = PDF()
    page_stream = ""
    y = PAGE_H - 96
    page_no = 1
    headers = (
        text_at(72, PAGE_H - 36, 8, "MARGIN READER - SAMPLE DOCUMENT")
        + text_at(72, PAGE_H - 50, 8, "a running head that repeats on every page")
    )
    page_stream += headers
    for block in blocks:
        needed = len(block) * 16 + 12
        if y - needed < 90:
            page_stream += text_at(300, 40, 9, str(page_no))
            pdf.add_page(page_stream)
            page_no += 1
            page_stream = headers
            y = PAGE_H - 96
        for line in block:
            page_stream += text_at(72, y, 11, line)
            y -= 16
        y -= 10
    page_stream += text_at(300, 40, 9, str(page_no))
    pdf.add_page(page_stream)
    return pdf


def two_column() -> PDF:
    left = [
        "Left column, opening.",
        "Attention is not a spotlight but a hand that keeps returning to the same sentence. The eye moves first; the mind arrives later.",
        "This paragraph continues on the left side of the page.",
    ]
    right = [
        "Right column, opening.",
        "A two column layout is common in journals. Text extraction must read each column in full before moving across.",
        "This paragraph continues on the right side of the page.",
    ]

    def wrap(text: str, width: int) -> list[str]:
        words, lines, line = text.split(), [], ""
        for word in words:
            candidate = f"{line} {word}".strip()
            if len(candidate) > width and line:
                lines.append(line)
                line = word
            else:
                line = candidate
        if line:
            lines.append(line)
        return lines

    stream = ""
    for blocks, x in ((left, 54), (right, 318)):
        y = PAGE_H - 90
        for block in blocks:
            for line in wrap(block, 38):
                stream += text_at(x, y, 10, line)
                y -= 14
            y -= 10
    pdf = PDF()
    pdf.add_page(stream)
    return pdf


def scanned() -> PDF:
    stream = "0.6 0.6 0.6 rg 72 300 468 200 re f\n"
    pdf = PDF()
    pdf.add_page(stream)
    return pdf


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "test-pdfs")
    out.mkdir(parents=True, exist_ok=True)
    (out / "reading-room.pdf").write_bytes(single_column().build())
    (out / "two-column.pdf").write_bytes(two_column().build())
    (out / "scan-only.pdf").write_bytes(scanned().build())
    for path in sorted(out.glob("*.pdf")):
        print(path.name, path.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
