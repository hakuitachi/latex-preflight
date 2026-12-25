import { PreflightResult } from "../latex/types";

const BT = String.fromCharCode(96);

export const CHECKLIST = [
  "All \\ref/\\cref targets resolve and no \\label is duplicated",
  "All figure files are present with relative paths",
  "No TODO/FIXME/??/red markup or draft macros remain",
  "Double-blind: author, affiliation, email, ORCID, funding and PDF metadata removed or anonymized",
  "Double-blind: code links use anonymous.4open.science (or equivalent)",
  "Venue template and review/submission options match the call for papers",
  "Unused figures removed from the submission archive",
  "Final PDF visually inspected (page limit, fonts embedded)",
];

function c(s: string): string {
  return BT + s + BT;
}

export function formatReportMarkdown(r: PreflightResult, generatedAt = new Date().toISOString()): string {
  const L: string[] = [];
  L.push("# LaTeX Preflight Report", "");
  L.push("- Root file: " + c(r.rootFile));
  L.push("- Mode: " + (r.tier === "pro" ? "Pro (multi-file project scan)" : "Free (single file)"));
  L.push("- Venue preset: " + c(r.venue));
  L.push("- Double-blind audit: " + (r.doubleBlindApplied ? "applied" : "not applied"));
  L.push("- Files scanned: " + r.scannedFiles.map((f) => c(f)).join(", "));
  L.push("- Generated: " + generatedAt);
  L.push("");
  L.push("## Readiness", "");
  L.push("**" + (r.ready ? "PASS" : "FAIL") + "** — readiness score **" + r.readinessScore + "/100**");
  L.push("");
  L.push("| Errors | Warnings | Info |", "|---:|---:|---:|");
  L.push("| " + r.counts.error + " | " + r.counts.warning + " | " + r.counts.info + " |");
  L.push("");
  L.push("## Issues", "");
  if (r.issues.length === 0) L.push("No issues found.");
  const cats = [...new Set(r.issues.map((i) => i.category))];
  for (const cat of cats) {
    L.push("### " + cat, "");
    L.push("| Severity | Location | Code | Message |", "|---|---|---|---|");
    for (const i of r.issues.filter((x) => x.category === cat)) {
      L.push("| " + i.severity + " | " + c(i.file + ":" + i.line) + " | " + c(i.code) + " | " + i.message.replace(/\|/g, "\\|") + " |");
    }
    L.push("");
  }
  L.push("## Submission sign-off checklist", "");
  for (const item of CHECKLIST) L.push("- [ ] " + item);
  L.push("");
  L.push("_Generated locally by LaTeX Preflight (draftledger). No manuscript content was uploaded._");
  return L.join("\n") + "\n";
}

export function formatReportJson(r: PreflightResult, generatedAt = new Date().toISOString()): string {
  return JSON.stringify(
    {
      tool: "draftledger.latex-preflight",
      version: "0.1.0",
      generatedAt,
      rootFile: r.rootFile,
      tier: r.tier,
      venue: r.venue,
      doubleBlindApplied: r.doubleBlindApplied,
      scannedFiles: r.scannedFiles,
      readiness: { status: r.ready ? "PASS" : "FAIL", score: r.readinessScore, ...r.counts },
      issues: r.issues,
      checklist: CHECKLIST,
      privacy: "Analyzed locally; no manuscript content uploaded.",
    },
    null,
    2
  ) + "\n";
}
