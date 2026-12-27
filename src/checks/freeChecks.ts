import * as fs from "fs";
import * as path from "path";
import { findCommands, lineOf, readGroup } from "../latex/parser";
import { Issue, SourceFile } from "../latex/types";

const REF_CMDS = ["ref", "eqref", "autoref", "cref", "Cref", "pageref", "vref", "Vref", "cpageref", "nameref", "Ref"];

export interface LabelDef {
  key: string;
  file: SourceFile;
  line: number;
  envKind?: "figure" | "table" | "equation";
}

export interface RefUse {
  key: string;
  file: SourceFile;
  line: number;
}

function envKindAt(text: string, idx: number): LabelDef["envKind"] {
  const re = /\\(begin|end)\{([A-Za-z*]+)\}/g;
  const stack: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && m.index < idx) {
    if (m[1] === "begin") stack.push(m[2]);
    else stack.pop();
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    const e = stack[i].replace(/\*$/, "");
    if (e === "figure" || e === "wrapfigure" || e === "subfigure") return "figure";
    if (e === "table" || e === "wraptable" || e === "subtable") return "table";
    if (["equation", "align", "gather", "multline", "eqnarray", "flalign", "alignat"].includes(e)) return "equation";
  }
  return undefined;
}

export function collectLabelsAndRefs(files: SourceFile[]): { labels: LabelDef[]; refs: RefUse[] } {
  const labels: LabelDef[] = [];
  const refs: RefUse[] = [];
  for (const f of files) {
    for (const h of findCommands(f.text, ["label"])) {
      const g = readGroup(f.text, h.argsStart);
      if (!g) continue;
      const key = g.content.trim();
      if (!key) continue;
      labels.push({ key, file: f, line: lineOf(f.text, h.index), envKind: envKindAt(f.text, h.index) });
    }
    for (const h of findCommands(f.text, REF_CMDS)) {
      const g = readGroup(f.text, h.argsStart);
      if (!g) continue;
      for (const k of g.content.split(",")) {
        const key = k.trim();
        if (key) refs.push({ key, file: f, line: lineOf(f.text, h.index) });
      }
    }
  }
  return { labels, refs };
}

export function checkCrossRefs(files: SourceFile[], tier: "free" | "pro", multiFileFree = false): Issue[] {
  const issues: Issue[] = [];
  const { labels, refs } = collectLabelsAndRefs(files);
  const labelSet = new Set(labels.map((l) => l.key));
  const refSet = new Set(refs.map((r) => r.key));

  for (const r of refs) {
    if (!labelSet.has(r.key)) {
      if (tier === "free" && multiFileFree) {
        // Multi-file manuscript: the label may live in an \input/\include file that Free does not scan.
        issues.push({
          code: "xref-unresolved-multifile",
          category: "xref",
          severity: "info",
          message:
            'Reference "' +
            r.key +
            '" has no matching \\label in this file. This manuscript uses \\input/\\include, so the label may be defined in another project file; the Free check cannot confirm it. Run the Pro project scan to check across files.',
          file: r.file.relPath,
          line: r.line,
          tier: "free",
        });
        continue;
      }
      issues.push({
        code: "xref-undefined",
        category: "xref",
        severity: "error",
        message:
          'Undefined reference "' +
          r.key +
          '" (no matching \\label' +
          (tier === "free" ? " in this file" : " in the project") +
          ").",
        file: r.file.relPath,
        line: r.line,
        tier: "free",
      });
    }
  }

  const seen = new Map<string, LabelDef>();
  for (const l of labels) {
    const prev = seen.get(l.key);
    if (prev) {
      issues.push({
        code: "xref-duplicate-label",
        category: "xref",
        severity: "error",
        message: "Duplicate \\label{" + l.key + "} (first defined at " + prev.file.relPath + ":" + prev.line + ").",
        file: l.file.relPath,
        line: l.line,
        tier: "free",
      });
    } else {
      seen.set(l.key, l);
    }
  }

  for (const l of seen.values()) {
    if (l.envKind && !refSet.has(l.key)) {
      issues.push({
        code: "xref-unreferenced-float",
        category: "xref",
        severity: "warning",
        message: l.envKind + ' label "' + l.key + '" is never referenced in the ' + (tier === "free" ? "current file" : "project") + ".",
        file: l.file.relPath,
        line: l.line,
        tier: "free",
      });
    }
  }
  return issues;
}

const GRAPHIC_EXTS = [".pdf", ".png", ".jpg", ".jpeg", ".eps", ".PDF", ".PNG", ".JPG", ".EPS"];

export function parseGraphicsPaths(files: SourceFile[]): string[] {
  const dirs: string[] = [];
  for (const f of files) {
    const re = /\\graphicspath\s*\{/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.text))) {
      const g = readGroup(f.text, m.index + m[0].length - 1);
      if (!g) continue;
      const inner = /\{([^}]*)\}/g;
      let d: RegExpExecArray | null;
      while ((d = inner.exec(g.content))) dirs.push(d[1].trim());
    }
  }
  return dirs;
}

export interface GraphicUse {
  target: string;
  file: SourceFile;
  line: number;
  resolved?: string;
}

export function collectGraphics(files: SourceFile[], rootDir: string): GraphicUse[] {
  const gpaths = parseGraphicsPaths(files);
  const uses: GraphicUse[] = [];
  for (const f of files) {
    for (const h of findCommands(f.text, ["includegraphics", "includesvg"])) {
      const g = readGroup(f.text, h.argsStart);
      if (!g) continue;
      const target = g.content.trim();
      if (!target || target.includes("\\") || target.includes("#")) continue;
      const bases = [rootDir, path.dirname(f.absPath)];
      const dirs: string[] = [...bases];
      for (const gp of gpaths) for (const b of bases) dirs.push(path.resolve(b, gp));
      const exts = path.extname(target) ? [""] : ["", ...GRAPHIC_EXTS];
      let resolved: string | undefined;
      outer: for (const d of dirs) {
        for (const e of exts) {
          const c = path.resolve(d, target + e);
          if (fs.existsSync(c) && fs.statSync(c).isFile()) {
            resolved = c;
            break outer;
          }
        }
      }
      uses.push({ target, file: f, line: lineOf(f.text, h.index), resolved });
    }
  }
  return uses;
}

export function checkGraphics(files: SourceFile[], rootDir: string): Issue[] {
  const issues: Issue[] = [];
  for (const u of collectGraphics(files, rootDir)) {
    if (/^([A-Za-z]:[\\/]|\/|~\/)/.test(u.target)) {
      issues.push({
        code: "graphics-absolute-path",
        category: "graphics",
        severity: "warning",
        message: 'Absolute image path "' + u.target + '" will break on the submission system and may leak your username.',
        file: u.file.relPath,
        line: u.line,
        tier: "free",
      });
    }
    if (!u.resolved) {
      issues.push({
        code: "graphics-missing",
        category: "graphics",
        severity: "error",
        message: 'Image file "' + u.target + '" not found (checked relative paths, \\graphicspath, and .pdf/.png/.jpg/.eps).',
        file: u.file.relPath,
        line: u.line,
        tier: "free",
      });
    }
  }
  return issues;
}

export function checkHazards(files: SourceFile[]): Issue[] {
  const issues: Issue[] = [];
  for (const f of files) {
    const lines = f.text.split("\n");
    const rawLines = f.raw.split("\n");
    lines.forEach((ln, i) => {
      const line = i + 1;
      const rawLn = rawLines[i] ?? ln;
      const push = (code: string, severity: Issue["severity"], message: string) =>
        issues.push({ code, category: "hazard", severity, message, file: f.relPath, line, tier: "free" });

      // Check raw line so standard LaTeX comment markers like "% TODO:" and "% FIXME:" are caught
      const marker = rawLn.match(/\b(TODO|FIXME|TBD|XXX)\b/);
      if (marker) push("hazard-todo", "warning", 'Leftover draft marker "' + marker[1] + '".');

      if (/\?\?/.test(ln) && !/\bhttps?:/.test(ln)) {
        push("hazard-question-marks", "warning", 'Placeholder "??" left in the source.');
      }

      if (/\\textcolor\s*(\[.*?\]\s*)?\{\s*red\s*\}/.test(ln) || /\\color\s*(\[.*?\]\s*)?\{\s*red\s*\}/.test(ln)) {
        push("hazard-red-markup", "warning", "Red review markup (\\textcolor{red} / \\color{red}) left in the manuscript.");
      }

      const draft = ln.match(/\\(sout|xout|todo|unsure|missingfigure)\b/);
      if (draft) {
        push("hazard-draft-macro", "warning", "Draft/review macro \\" + draft[1] + " left in the manuscript.");
      }

      if (/\\documentclass\s*\[[^\]]*\bdraft\b/.test(ln) || /\\usepackage\s*\[[^\]]*\bdraft\b[^\]]*\]\s*\{graphicx\}/.test(ln)) {
        push("hazard-draft-mode", "warning", "Document or graphicx is in draft mode.");
      }
    });
  }
  return issues;
}
