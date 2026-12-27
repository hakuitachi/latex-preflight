import * as fs from "fs";
import * as path from "path";
import { loadProject, loadSource } from "./latex/parser";
import { Issue, PreflightOptions, PreflightResult, SourceFile } from "./latex/types";
import { checkCrossRefs, checkGraphics, checkHazards, collectGraphics } from "./checks/freeChecks";
import { checkAnonymity } from "./checks/anonymity";
import { checkVenue, shouldApplyDoubleBlind } from "./checks/venue";
import { checkDeadMacros, checkUnusedFigures } from "./checks/assets";


const INCLUDE_CMD_RE = /\\(?:input|include|subfile|subfileinclude|InputIfFileExists)\s*\{([^}]*)\}|\\input\s+([^\s{}\\]+)/g;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "bundle", ".venv", "__pycache__"]);

function includeTargets(text: string): string[] {
  const out: string[] = [];
  INCLUDE_CMD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INCLUDE_CMD_RE.exec(text))) {
    const t = (m[1] ?? m[2] ?? "").trim();
    if (t && !t.includes("\\") && !t.includes("#")) out.push(t);
  }
  return out;
}

function listTex(dir: string, depth: number, acc: string[]): void {
  if (depth < 0 || acc.length > 400) return;
  let ents: fs.Dirent[];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) listTex(p, depth - 1, acc);
    } else if (/\.(tex|ltx)$/i.test(e.name)) {
      acc.push(p);
    }
  }
}

function stripCommentsSafe(src: string): string {
  return src.replace(/(^|[^\\])%.*$/gm, "$1");
}

/**
 * Free tier: is this file part of a multi-file manuscript?
 * True when the file itself uses \input/\include/\subfile, or when another nearby .tex file includes it.
 */
export function isMultiFileManuscript(absPath: string, text: string): boolean {
  if (includeTargets(text).length > 0) return true;
  const dir = path.dirname(absPath);
  const parent = path.dirname(dir);
  const candidates: string[] = [];
  listTex(parent, 3, candidates);
  const self = path.resolve(absPath);
  for (const c of candidates) {
    if (path.resolve(c) === self) continue;
    let raw = "";
    try {
      raw = fs.readFileSync(c, "utf8");
    } catch {
      continue;
    }
    for (const t of includeTargets(stripCommentsSafe(raw))) {
      const bases = [path.dirname(c), parent, dir];
      for (const b of bases) {
        for (const cand of [path.resolve(b, t), path.resolve(b, t + ".tex")]) {
          if (cand === self) return true;
        }
      }
    }
  }
  return false;
}

export function computeScore(issues: Issue[]): { score: number; counts: PreflightResult["counts"]; ready: boolean } {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  const score = Math.max(0, 100 - 5 * counts.error - 2 * counts.warning - 1 * counts.info);
  return { score, counts, ready: counts.error === 0 };
}

const SEV_ORDER = { error: 0, warning: 1, info: 2 } as const;

export function sortIssues(issues: Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.code.localeCompare(b.code)
  );
}

/**
 * Run preflight. Free: only the active file. Pro: recursive multi-file project + Pro audits.
 * 100% local: reads files from disk only; performs no network requests.
 */
export function runPreflight(rootAbs: string, opts: PreflightOptions): PreflightResult {
  const isPro = opts.tier === "pro";
  const rootDir = path.dirname(rootAbs);
  let files: SourceFile[];
  const issues: Issue[] = [];

  if (isPro) {
    const proj = loadProject(rootAbs, true);
    files = proj.files;
    for (const m of proj.missing) {
      issues.push({
        code: "project-missing-input",
        category: "project",
        severity: "error",
        message: 'Included file "' + m.target + '" not found.',
        file: m.from.relPath,
        line: m.line,
        tier: "pro",
      });
    }
  } else {
    files = [loadSource(rootAbs, rootDir)];
  }

  const multiFileFree = !isPro && isMultiFileManuscript(rootAbs, files[0].text);
  issues.push(...checkCrossRefs(files, opts.tier, multiFileFree));
  issues.push(...checkGraphics(files, rootDir));
  issues.push(...checkHazards(files));

  let doubleBlindApplied = false;
  if (isPro) {
    doubleBlindApplied = shouldApplyDoubleBlind(files, opts.venue, opts.doubleBlind);
    if (doubleBlindApplied) issues.push(...checkAnonymity(files));
    issues.push(...checkVenue(files, opts.venue, collectGraphics(files, rootDir)));
    issues.push(...checkUnusedFigures(files, rootDir));
    issues.push(...checkDeadMacros(files));
  }

  const sorted = sortIssues(issues);
  const { counts } = computeScore(sorted);
  // Informational multi-file notices are listed, but they are not errors and cost no points.
  const scored = sorted.filter((i) => i.code !== "xref-unresolved-multifile");
  const { score, ready } = computeScore(scored);
  return {
    tier: opts.tier,
    venue: opts.venue,
    doubleBlindApplied,
    rootFile: files[0].relPath,
    scannedFiles: files.map((f) => f.relPath),
    issues: sorted,
    counts,
    readinessScore: score,
    ready,
  };
}
