# Changelog

## 0.1.10 (2026-12-28)

- README links the tutorial published on 2026-12-28: how to check a LaTeX manuscript before submission.
- README installation instructions no longer reference the old 0.1.0 VSIX. They lead with Open VSX for Cursor, VSCodium, and Windsurf, and explain installing the current VSIX from Open VSX in VS Code.

## 0.1.9 (2026-12-27)

- Store description and keywords now name LaTeX submission checking, undefined references, and missing figures more directly. Extension ID is unchanged.

## 0.1.8 (2026-12-27)

- Free tier: in multi-file manuscripts that use \input or \include, references with no matching label in the current file are informational notices instead of errors, and they do not reduce the readiness score. Single-file manuscripts still report truly undefined references as errors. Pro keeps the full cross-file scan.
- Fixed singular/plural wording such as "1 error".

## 0.1.3 (2026-12-27)

- Added a 4-step Getting Started walkthrough (open a .tex file, run the first local check, review Pro capabilities, Unlock Pro ($19) or enter a license key). It never opens on startup; open it from the Walkthrough panel or `LaTeX Preflight: Open Getting Started Walkthrough`.
- Free check output now ends with one line quantifying project files and Pro-only checks not covered, plus `Unlock Pro ($19)`. Pro feature prompts include the same count.
- README outbound product and checkout links carry `utm_source=github`.

## 0.1.2 (2026-12-27)

- Store README now leads with the demo image, a Free vs. Pro ($19 one-time) comparison, and an Unlock Pro checkout link.
- Restored the full Free vs. Pro feature table.
- Command Palette adds `LaTeX Preflight: Unlock Pro ($19)`, which opens the Creem checkout.
- Pro prompts use an `Unlock Pro ($19)` action. Free status-bar click offers the same checkout, only when clicked.

## 0.1.1 (2026-12-26)

- New distinct vector icon (preflight checklist with double-blind mask badge).
- Test fixture already uses the synthetic grant number 99001234.
- Store and README visuals refreshed; no functional changes.

## 0.1.0 (2026-12-25)

- Initial local MVP of LaTeX Preflight.
- Free single-file checks: cross-reference integrity, broken figure paths, and submission hazards.
- Pro checks: multi-file project scan, double-blind anonymization audit, venue presets, unused figures, dead macros, and Markdown/JSON report export.
- Creem client license validation reused from CiteCheck for BibTeX (no API key bundled; local test license disabled by default).
