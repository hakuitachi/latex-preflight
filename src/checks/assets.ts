import * as fs from "fs";
import * as path from "path";
import { collectGraphics } from "./freeChecks";
import { lineOf, toPosix } from "../latex/parser";
import { Issue, SourceFile } from "../latex/types";

const IMG_EXT = /\.(pdf|png|jpe?g|eps|svg)$/i;
const SKIP_DIRS = new Set(["node_modules", ".git", "_minted", "build", "out"]);

function walk(dir: string, out: string[], depth = 0) {
  if (depth > 6) return;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out, depth + 1);
    } else if (IMG_EXT.test(e.name)) {
      out.push(path.join(dir, e.name));
    }
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
}

export function checkUnusedFigures(files: SourceFile[], rootDir: string): Issue[] {
  const used = new Set<string>();
  for (const g of collectGraphics(files, rootDir)) if (g.resolved) used.add(path.resolve(g.resolved));
  const allText = files.map((f) => f.text).join("\n");
  const images: string[] = [];
  walk(rootDir, images);
  const issues: Issue[] = [];
  for (const img of images.sort()) {
    if (used.has(path.resolve(img))) continue;
    const base = path.basename(img);
    const stem = base.replace(IMG_EXT, "");
    if (allText.includes(base) || new RegExp("\\{" + escapeRe(stem) + "\\}").test(allText)) continue;
    const size = fs.statSync(img).size;
    issues.push({
      code: "assets-unused-figure",
      category: "assets",
      severity: "info",
      message: 'Image "' + toPosix(path.relative(rootDir, img)) + '" (' + Math.round(size / 1024) + " KB) is not referenced by any \\includegraphics; remove it from the submission archive.",
      file: files[0].relPath,
      line: 1,
      tier: "pro",
    });
  }
  return issues;
}

export function checkDeadMacros(files: SourceFile[]): Issue[] {
  const issues: Issue[] = [];
  const defs: { name: string; file: SourceFile; index: number }[] = [];
  for (const f of files) {
    const re = /\\(newcommand|renewcommand|providecommand|DeclareRobustCommand)\*?\s*\{?\s*\\([A-Za-z@]+)\s*\}?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.text))) defs.push({ name: m[2], file: f, index: m.index });
    const dre = /\\def\s*\\([A-Za-z@]+)/g;
    while ((m = dre.exec(f.text))) defs.push({ name: m[1], file: f, index: m.index });
  }
  const allText = files.map((f) => f.text).join("\n");
  for (const d of defs) {
    const useRe = new RegExp("\\\\" + d.name + "(?![A-Za-z@])", "g");
    let count = 0;
    while (useRe.exec(allText)) count++;
    const defCount = defs.filter((x) => x.name === d.name).length;
    if (count <= defCount) {
      issues.push({
        code: "macros-dead",
        category: "macros",
        severity: "info",
        message: "Macro \\" + d.name + " is defined but never used.",
        file: d.file.relPath,
        line: lineOf(d.file.text, d.index),
        tier: "pro",
      });
    }
  }
  return issues;
}
