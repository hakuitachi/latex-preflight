import * as path from "path";
import { loadProject } from "../latex/parser";
import { runPreflight } from "../preflight";
import { PreflightOptions, PreflightResult } from "../latex/types";

/** Pro-only capability groups that the Free single-file check does not run. */
export const PRO_ONLY_CHECKS = [
  "multi-file project scan",
  "double-blind anonymization audit",
  "venue compliance rules",
  "unused figures and dead macros",
  "Markdown/JSON submission report export",
] as const;

export interface FreeCoverage {
  /** Files scanned by the Free check (always the current file). */
  scannedFiles: number;
  /** Other .tex files reachable from the project root via \\input/\\include/\\subfile. */
  uncheckedFiles: number;
  /** Issues found by a local Pro scan that the Free check did not report. */
  proOnlyFindings: number;
  proOnlyChecks: number;
}

function key(i: { file: string; line: number; code: string }): string {
  return i.file + ":" + i.line + ":" + i.code;
}

/**
 * Quantify what the Free single-file check left out, by running the Pro project scan locally
 * (disk reads only, no network). Never throws: falls back to zeros if files cannot be read.
 */
export function measureFreeCoverage(
  activeAbs: string,
  projectRootAbs: string,
  freeResult: PreflightResult,
  opts: Omit<PreflightOptions, "tier">
): FreeCoverage {
  const base: FreeCoverage = { scannedFiles: 1, uncheckedFiles: 0, proOnlyFindings: 0, proOnlyChecks: PRO_ONLY_CHECKS.length };
  try {
    const rootDir = path.dirname(projectRootAbs);
    const proj = loadProject(projectRootAbs, true);
    const active = path.resolve(activeAbs);
    const unchecked = proj.files.filter((f) => path.resolve(f.absPath) !== active);
    const uncheckedRel = new Set(unchecked.map((f) => f.relPath));
    const pro = runPreflight(projectRootAbs, { tier: "pro", venue: opts.venue, doubleBlind: opts.doubleBlind });
    const freeKeys = new Set(freeResult.issues.map(key));
    const activeRel = path.relative(rootDir, active).split(path.sep).join("/") || path.basename(active);
    let findings = 0;
    for (const i of pro.issues) {
      if (i.tier === "pro" || uncheckedRel.has(i.file)) {
        findings++;
      } else if (i.file === activeRel && !freeKeys.has(key(i))) {
        // Same file, but cross-file resolution in the project scan can surface extra issues.
        findings++;
      }
    }
    return { ...base, uncheckedFiles: unchecked.length, proOnlyFindings: findings };
  } catch {
    return base;
  }
}

function plural(n: number, one: string, many: string): string {
  return n + " " + (n === 1 ? one : many);
}

/** One concise line, e.g. "2 more project files and 5 extra checks available in Pro (7 more findings). Unlock Pro ($19)." */
export function formatFreeProFooter(c: FreeCoverage): string {
  const parts: string[] = [];
  if (c.uncheckedFiles > 0) parts.push(plural(c.uncheckedFiles, "more project file", "more project files"));
  parts.push(plural(c.proOnlyChecks, "extra check", "extra checks"));
  let line = parts.join(" and ") + " available in Pro";
  if (c.proOnlyFindings > 0) line += " (" + plural(c.proOnlyFindings, "more finding", "more findings") + ")";
  return line + ". Unlock Pro ($19).";
}

/** Plain-text check output shown in the "LaTeX Preflight" output panel. */
export function formatCheckOutput(r: PreflightResult, footer?: string): string {
  const L: string[] = [];
  L.push(
    "LaTeX Preflight (" +
      (r.tier === "pro" ? "Pro project scan, " + plural(r.scannedFiles.length, "file", "files") : "Free, current file") +
      "): " +
      (r.ready ? "PASS" : "FAIL") +
      " " +
      r.readinessScore +
      "/100 — " +
      plural(r.counts.error, "error", "errors") +
      ", " +
      plural(r.counts.warning, "warning", "warnings") +
      ", " +
      r.counts.info +
      " info"
  );
  L.push("Files scanned: " + r.scannedFiles.join(", "));
  L.push("");
  if (r.issues.length === 0) L.push("No issues found.");
  for (const i of r.issues) {
    L.push(i.severity.padEnd(7) + " " + i.file + ":" + i.line + "  [" + i.code + "] " + i.message);
  }
  if (footer) {
    L.push("");
    L.push(footer);
  }
  return L.join("\n") + "\n";
}
