# LaTeX Preflight Report

- Root file: `main.tex`
- Mode: Pro (multi-file project scan)
- Venue preset: `neurips`
- Double-blind audit: applied
- Files scanned: `main.tex`, `sections/method.tex`, `sections/experiments.tex`
- Generated: 2026-12-25T19:40:00+08:00

## Readiness

**FAIL** — readiness score **38/100**

| Errors | Warnings | Info |
|---:|---:|---:|
| 9 | 7 | 3 |

## Issues

### assets

| Severity | Location | Code | Message |
|---|---|---|---|
| info | `main.tex:1` | `assets-unused-figure` | Image "figures/unused_plot.png" (1 KB) is not referenced by any \includegraphics; remove it from the submission archive. |

### venue

| Severity | Location | Code | Message |
|---|---|---|---|
| info | `main.tex:2` | `venue-neurips-review` | NeurIPS style loaded without [final]/[preprint]: treated as double-blind submission; anonymity audit applied. |

### anonymity

| Severity | Location | Code | Message |
|---|---|---|---|
| error | `main.tex:7` | `anon-pdf-metadata` | PDF metadata pdfauthor="Jane Doe" leaks the author name. |
| error | `main.tex:14` | `anon-author-block` | \author{...} reveals author identity in double-blind mode: "Jane Doe \\ Example University \\ jane.doe@example.edu". |
| error | `main.tex:14` | `anon-email` | Email address "jane.doe@example.edu" may identify the authors. |
| warning | `main.tex:32` | `anon-funding` | Funding/acknowledgement disclosure "supported by the NSFC" can reveal the authors; move it to the camera-ready version. |
| error | `main.tex:33` | `anon-repo-url` | Non-anonymous repository URL "https://github.com/janedoe-lab/secret-paper" reveals the owner account. Use an anonymized link (e.g. anonymous.4open.science). |
| warning | `main.tex:35` | `anon-self-reference` | Self-identifying phrasing "in our previous work": cite your own prior work in the third person (e.g. "Smith et al. [3] proposed"). |
| error | `sections/experiments.tex:10` | `anon-orcid` | ORCID identifier "0000-0002-1825-0097" identifies the author. |

### macros

| Severity | Location | Code | Message |
|---|---|---|---|
| info | `main.tex:10` | `macros-dead` | Macro \deadmacro is defined but never used. |

### xref

| Severity | Location | Code | Message |
|---|---|---|---|
| error | `main.tex:26` | `xref-undefined` | Undefined reference "fig:missingref" (no matching \label in the project). |
| warning | `main.tex:51` | `xref-unreferenced-float` | figure label "fig:gone" is never referenced in the project. |
| error | `main.tex:54` | `xref-duplicate-label` | Duplicate \label{fig:arch} (first defined at main.tex:44). |
| error | `sections/experiments.tex:3` | `xref-undefined` | Undefined reference "tab:missing" (no matching \label in the project). |
| warning | `sections/experiments.tex:7` | `xref-unreferenced-float` | table label "tab:results" is never referenced in the project. |

### hazard

| Severity | Location | Code | Message |
|---|---|---|---|
| warning | `main.tex:29` | `hazard-todo` | Leftover draft marker "TODO". |
| warning | `main.tex:30` | `hazard-red-markup` | Red review markup (\textcolor{red} / \color{red}) left in the manuscript. |
| warning | `sections/experiments.tex:9` | `hazard-todo` | Leftover draft marker "FIXME". |

### graphics

| Severity | Location | Code | Message |
|---|---|---|---|
| error | `main.tex:49` | `graphics-missing` | Image file "missing_diagram" not found (checked relative paths, \graphicspath, and .pdf/.png/.jpg/.eps). |

## Submission sign-off checklist

- [ ] All \ref/\cref targets resolve and no \label is duplicated
- [ ] All figure files are present with relative paths
- [ ] No TODO/FIXME/??/red markup or draft macros remain
- [ ] Double-blind: author, affiliation, email, ORCID, funding and PDF metadata removed or anonymized
- [ ] Double-blind: code links use anonymous.4open.science (or equivalent)
- [ ] Venue template and review/submission options match the call for papers
- [ ] Unused figures removed from the submission archive
- [ ] Final PDF visually inspected (page limit, fonts embedded)

_Generated locally by LaTeX Preflight (draftledger). No manuscript content was uploaded._
