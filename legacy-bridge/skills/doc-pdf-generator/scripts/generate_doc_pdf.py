#!/usr/bin/env python3
"""Generate DOC-compatible (RTF) and PDF files from plain text or markdown."""

from __future__ import annotations

import argparse
import pathlib
import sys
import textwrap
from typing import List


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Create .doc (RTF) and .pdf outputs from text/markdown content."
    )
    parser.add_argument(
        "--input",
        default="-",
        help="Input file path or '-' for stdin (default: -).",
    )
    parser.add_argument(
        "--title",
        default="Document",
        help="Document title.",
    )
    parser.add_argument("--doc-out", help="Output .doc file path (RTF content).")
    parser.add_argument("--pdf-out", help="Output .pdf file path.")
    args = parser.parse_args()

    if not args.doc_out and not args.pdf_out:
        parser.error("At least one output path is required: --doc-out and/or --pdf-out.")

    return args


def read_input(path: str) -> str:
    if path == "-":
        return sys.stdin.read()
    return pathlib.Path(path).read_text(encoding="utf-8")


def normalize_lines(title: str, source: str) -> List[str]:
    lines: List[str] = [title.strip(), ""]
    for raw in source.splitlines():
        line = raw.replace("\t", "    ").rstrip()
        if line.startswith("#"):
            line = line.lstrip("#").strip().upper()
        lines.append(line)
    return lines


def wrap_lines(lines: List[str], width: int) -> List[str]:
    wrapped: List[str] = []
    for line in lines:
        if not line:
            wrapped.append("")
            continue
        wrapped.extend(textwrap.wrap(line, width=width) or [""])
    return wrapped


def escape_rtf(value: str) -> str:
    return value.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")


def render_rtf(title: str, lines: List[str]) -> str:
    body = []
    for idx, line in enumerate(lines):
        if idx == 0:
            body.append(r"\b\fs32 " + escape_rtf(line) + r"\b0\fs22\par")
            body.append(r"\par")
            continue
        body.append(escape_rtf(line) + r"\par")
    joined = "\n".join(body)
    return "{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}\n\\f0\\fs22\n" + joined + "\n}\n"


def escape_pdf_text(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
    )


def render_pdf_stream(page_lines: List[str]) -> bytes:
    commands = ["BT", "/F1 11 Tf", "50 792 Td"]
    if page_lines:
        commands.append(f"({escape_pdf_text(page_lines[0])}) Tj")
    for line in page_lines[1:]:
        commands.append("0 -14 Td")
        commands.append(f"({escape_pdf_text(line)}) Tj")
    commands.append("ET")
    return ("\n".join(commands) + "\n").encode("latin-1", errors="replace")


def build_pdf(lines: List[str]) -> bytes:
    lines_per_page = 48
    pages = [
        lines[i : i + lines_per_page]
        for i in range(0, max(len(lines), 1), lines_per_page)
    ] or [[""]]

    objects: List[bytes] = []

    def add_obj(payload: bytes) -> int:
        objects.append(payload)
        return len(objects)

    catalog_id = add_obj(b"")
    pages_id = add_obj(b"")
    font_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    page_ids: List[int] = []
    for page in pages:
        stream = render_pdf_stream(page)
        content_id = add_obj(
            (
                f"<< /Length {len(stream)} >>\nstream\n".encode("ascii")
                + stream
                + b"endstream"
            )
        )
        page_id = add_obj(
            (
                f"<< /Type /Page /Parent {pages_id} 0 R "
                f"/MediaBox [0 0 595 842] "
                f"/Resources << /Font << /F1 {font_id} 0 R >> >> "
                f"/Contents {content_id} 0 R >>"
            ).encode("ascii")
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")
    objects[pages_id - 1] = (
        f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
    )

    pdf = b"%PDF-1.4\n"
    offsets: List[int] = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{index} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"

    xref_offset = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n".encode("ascii")
    pdf += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        pdf += f"{offset:010d} 00000 n \n".encode("ascii")

    pdf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
        f"startxref\n{xref_offset}\n%%EOF\n"
    ).encode("ascii")

    return pdf


def ensure_parent(path: pathlib.Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)


def main() -> int:
    args = parse_args()
    source = read_input(args.input)
    normalized = normalize_lines(args.title, source)
    wrapped = wrap_lines(normalized, width=92)

    created: List[str] = []
    if args.doc_out:
        doc_path = pathlib.Path(args.doc_out)
        ensure_parent(doc_path)
        doc_path.write_text(render_rtf(args.title, wrapped), encoding="utf-8")
        created.append(str(doc_path.resolve()))

    if args.pdf_out:
        pdf_path = pathlib.Path(args.pdf_out)
        ensure_parent(pdf_path)
        pdf_path.write_bytes(build_pdf(wrapped))
        created.append(str(pdf_path.resolve()))

    for entry in created:
        print(entry)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

