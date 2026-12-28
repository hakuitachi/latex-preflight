# LaTeX Preflight — Submission & Double-Blind Anonymization Check

**Catch submission-blocking mistakes before the editor does.** LaTeX Preflight checks your paper locally inside **VS Code, Cursor, Windsurf, and VSCodium**: broken cross-references, missing figures, leftover TODOs and red review markup, and — in Pro — double-blind identity leaks across a multi-file project.

[**Unlock Pro — $19 one-time**](https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp?utm_source=github) · [Product page](https://draftledger.store/products/latex-preflight?utm_source=github) · [Privacy](https://draftledger.store/privacy/latex-preflight?utm_source=github)

![LaTeX Preflight — local submission and double-blind check in VS Code](https://raw.githubusercontent.com/hakuitachi/latex-preflight/main/docs/images/01-cover.png)

## Free vs. Pro

| Feature | Free | Pro ($19 one-time) |
|---|---|---|
| Current-file checks: broken refs, missing figures, TODO and red-markup leftovers | Unlimited | Unlimited |
| Multi-file project scan, double-blind anonymization audit, venue presets, unused figures, and report export | — | Included |

All paper analysis runs **100% locally**. Your `.tex` content, manuscript text, and file paths are never uploaded.

## Visual Walkthrough

| Double-Blind Anonymization Audit | Venue Presets & Cross-Ref Integrity |
|---|---|
| ![Double-Blind Audit](https://raw.githubusercontent.com/hakuitachi/latex-preflight/main/docs/images/02-double-blind.png) | ![Venue Presets](https://raw.githubusercontent.com/hakuitachi/latex-preflight/main/docs/images/03-venue-presets.png) |

| Multi-File Project Scan & Exportable Preflight Report |
|---|
| ![Preflight Report](https://raw.githubusercontent.com/hakuitachi/latex-preflight/main/docs/images/04-preflight-report.png) |

## Free vs. Pro details

| Feature | Free | Pro ($19 one-time via Creem) |
|---|---|---|
| Current `.tex` file: undefined `\ref`, `\eqref`, `\autoref`, `\cref`, `\Cref`, `\pageref` | Unlimited | Unlimited |
| Duplicate `\label` and unreferenced figure/table/equation labels | Unlimited | Unlimited |
| Broken `\includegraphics` paths (relative paths, `\graphicspath`, `.pdf/.png/.jpg/.eps`) | Unlimited | Unlimited |
| Submission hazards: TODO, FIXME, TBD, XXX, `??`, red markup, `\sout` and draft macros | Unlimited | Unlimited |
| Multi-file project scan (`\input`, `\include`, `\subfile`) | — | Included |
| Double-blind anonymization audit (authors, affiliations, emails, ORCID, funding, repository URLs, self-references, PDF metadata) | — | Included |
| Venue presets: IEEE, NeurIPS, CVPR, ICML, Springer, Elsevier, generic | — | Included |
| Unused figure files and unused `\newcommand` macros | — | Included |
| Markdown / JSON preflight report with readiness score and sign-off checklist | — | Included |

Pro is a **Bring-Your-Own-License** one-time $19 purchase billed outside the extension marketplace via [Creem checkout](https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp?utm_source=github). After purchase, run `LaTeX Preflight: Activate Pro License` and paste the license key from your Creem receipt. Free features remain free.

## Commands

- `LaTeX Preflight: Check Current .tex File` (Free)
- `LaTeX Preflight: Scan Project (Pro)`
- `LaTeX Preflight: Double-Blind Anonymization Audit (Pro)`
- `LaTeX Preflight: Select Venue Preset`
- `LaTeX Preflight: Export Preflight Report (Pro)`
- `LaTeX Preflight: Unlock Pro ($19)` — opens the Creem checkout
- `LaTeX Preflight: Activate Pro License` / `Check License Status` / `Deactivate Pro License on This Device`

## Install

### From Open VSX (Cursor, VSCodium, Windsurf, and other editors that use Open VSX)

LaTeX Preflight is published on [Open VSX](https://open-vsx.org/extension/draftledger/latex-preflight):

1. Open the Extensions view (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Search for **LaTeX Preflight** or `draftledger.latex-preflight`, and click **Install**.

### From a .vsix file (VS Code)

VS Code installs extensions from the Microsoft Marketplace, where LaTeX Preflight is not listed. Install the current `.vsix` from Open VSX instead:

1. Open the [Open VSX listing](https://open-vsx.org/extension/draftledger/latex-preflight) and download the `.vsix` file of the latest version.
2. In VS Code, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`), run `Extensions: Install from VSIX...`, and select the downloaded file.
3. Or run `code --install-extension <downloaded-file>.vsix` in a terminal.

## Limitations

Checks are heuristic source-text checks. They do not compile your paper and do not replace the official call for papers. Venue advisories (for example abstract length) should be confirmed against the current author guidelines.

## Privacy

Paper analysis is local. The only network requests are Pro license activation, validation, and deactivation against Creem (`/v1/client/licenses/*`), which send the license key and a device label. No API key is bundled.

Privacy policy: https://draftledger.store/privacy/latex-preflight?utm_source=github

**Related Academic Tools & Resources**
- Product Page: [Draft & Ledger — LaTeX Preflight](https://draftledger.store/products/latex-preflight?utm_source=github)
- Creem checkout ($19 one-time): [Unlock Pro — $19 one-time](https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp?utm_source=github)
- Companion Extension: [CiteCheck for BibTeX](https://github.com/hakuitachi/citecheck-bibtex) (Crossref/OpenAlex DOI & retraction check)
- Free Web Academic Micro-Tools: [CiteFlow Web Hub](https://citeflow-web-hub.vercel.app)
- Built by the team behind [AutoResearch](https://autoresearch.me) and [Draft & Ledger](https://draftledger.store?utm_source=github).

## Tutorial

How to check a LaTeX manuscript before submission, including multi-file manuscripts and a synthetic example: [LaTeX Preflight tutorial](https://gist.github.com/hakuitachi/476784c4866b2cc89ab6870c59a4b446).

## Other steps before you submit

LaTeX Preflight covers the manuscript check before submission. Two companion extensions cover the other submission steps. They are separate installs.

- [Booktabs Studio](https://open-vsx.org/extension/draftledger/booktabs-studio?utm_source=github) turns CSV, Markdown, and JSON experiment logs into publication-grade booktabs tables.
- [CiteCheck for BibTeX](https://open-vsx.org/extension/draftledger/citecheck-bibtex?utm_source=github) checks the reference list for DOI mismatches, hallucinated entries, and retractions.
