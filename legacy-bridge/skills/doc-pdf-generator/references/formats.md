# Output Formats

## DOC Output

- `--doc-out` writes a `.doc` file containing valid RTF.
- Most office suites (Word, LibreOffice, Google Docs import) open this format.
- Use for editable handoff.

## PDF Output

- `--pdf-out` writes a standard PDF 1.4 file with Helvetica text.
- No external Python dependencies are required.
- Use for fixed-layout sharing and approvals.

## Input Guidance

- Prefer markdown/plain text input.
- Headings beginning with `#` are normalized to uppercase section titles.
- Long lines are wrapped automatically for both outputs.

## Troubleshooting

- If Word warns about format mismatch, open and re-save as `.docx` in Word.
- If you need rich styling/tables/images, extend the script or use a dedicated docx pipeline.
