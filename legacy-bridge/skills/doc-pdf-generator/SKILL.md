---
name: doc-pdf-generator
description: Generate DOC-compatible and PDF documents from markdown/plain-text content with deterministic scripts. Use when users ask to create, export, or deliver reports/proposals/specifications in `.doc` and/or `.pdf` formats from existing notes, outlines, or generated text.
---

# DOC/PDF Generator

## Workflow

1. Collect source content and required output filenames.
2. Run `scripts/generate_doc_pdf.py` to generate `.doc` and/or `.pdf`.
3. Validate created files and report absolute output paths.

## Command

```bash
python3 scripts/generate_doc_pdf.py \
  --input /absolute/path/source.md \
  --title "Modernization Assessment" \
  --doc-out /absolute/path/output/assessment.doc \
  --pdf-out /absolute/path/output/assessment.pdf
```

## Stdin Mode

```bash
cat /absolute/path/notes.txt | python3 scripts/generate_doc_pdf.py \
  --title "Release Notes" \
  --doc-out /absolute/path/output/release-notes.doc \
  --pdf-out /absolute/path/output/release-notes.pdf
```

## Rules

- Provide absolute output paths in final response.
- Keep source text clean before generation (remove binary snippets/log noise).
- Prefer generating both formats in one run when user asks for deliverables.
- If user explicitly requests `.docx`, explain this skill generates `.doc` (RTF) and `.pdf`, then offer conversion if local tooling exists.

## Resources

- `scripts/generate_doc_pdf.py`: deterministic `.doc` (RTF) and `.pdf` generator without external dependencies.
- `references/formats.md`: output constraints, expectations, and troubleshooting.
