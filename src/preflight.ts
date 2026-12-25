import * as path from "path";
import { loadProject, loadSource } from "./latex/parser";
import { Issue, PreflightOptions, PreflightResult, SourceFile } from "./latex/types";
import { checkCrossRefs, checkGraphics, checkHazards, collectGraphics } from "./checks/freeChecks";
import { checkAnonymity } from "./checks/anonymity";
import { checkVenue, shouldApplyDoubleBlind } from "./checks/venue";
import { checkDeadMacros, checkUnusedFigures } from "./checks/assets";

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

  issues.push(...checkCrossRefs(files, opts.tier));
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
  const { score, counts, ready } = computeScore(sorted);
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
