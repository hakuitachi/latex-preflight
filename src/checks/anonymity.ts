import { findCommands, lineOf, readGroup } from "../latex/parser";
import { Issue, SourceFile } from "../latex/types";

const ANON_PLACEHOLDER = /\b(anonymous|anon\.?|blind(ed)?|withheld|omitted|redacted|hidden for (double[- ]blind )?review|submission\s*#?\s*\d+)\b/i;

function push(issues: Issue[], f: SourceFile, index: number, code: string, severity: Issue["severity"], message: string) {
  issues.push({ code, category: "anonymity", severity, message, file: f.relPath, line: lineOf(f.text, index), tier: "pro" });
}

function scanLines(f: SourceFile, re: RegExp, cb: (m: RegExpExecArray, index: number) => void) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m: RegExpExecArray | null;
  while ((m = g.exec(f.text))) {
    cb(m, m.index);
    if (m[0].length === 0) g.lastIndex++;
  }
}

export function checkAnonymity(files: SourceFile[]): Issue[] {
  const issues: Issue[] = [];
  for (const f of files) {
    // Author / affiliation commands
    for (const h of findCommands(f.text, ["author", "affiliation", "affiliations", "institute", "affil", "IEEEauthorblockN", "IEEEauthorblockA", "address", "email", "orcid", "thanks"])) {
      const g = readGroup(f.text, h.argsStart);
      if (!g) continue;
      const body = g.content.replace(/\\(and|thanks|IEEEauthorrefmark)\b/g, " ").trim();
      if (!body) continue;
      if (ANON_PLACEHOLDER.test(body) && !/@|orcid/i.test(body)) continue;
      const sev: Issue["severity"] = h.name === "thanks" ? "warning" : "error";
      push(issues, f, h.index, "anon-author-block", sev, "\\" + h.name + "{...} reveals author identity in double-blind mode: \"" + body.replace(/\s+/g, " ").slice(0, 60) + "\".");
    }

    // Emails
    scanLines(f, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m, i) => {
      if (/anonymous|example\.com$/i.test(m[0])) return;
      push(issues, f, i, "anon-email", "error", "Email address \"" + m[0] + "\" may identify the authors.");
    });

    // ORCID
    scanLines(f, /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b|orcid\.org\/\S+/gi, (m, i) => {
      push(issues, f, i, "anon-orcid", "error", "ORCID identifier \"" + m[0] + "\" identifies the author.");
    });

    // Funding (report once per line)
    const fundingLines = new Set<number>();
    scanLines(f, /\b(NSFC|National Natural Science Foundation|NSF|ERC|European Research Council|Grant\s+(No\.?|Number|#)|funded by|supported (in part )?by (the )?(grant|fund|project|NSF|NSFC)|under grants?)\b|\\begin\{acks\}|\\section\*?\{Acknowledge?ments?\}|\\begin\{ack\}/gi, (m, i) => {
      const ln = lineOf(f.text, i);
      if (fundingLines.has(ln)) return;
      fundingLines.add(ln);
      push(issues, f, i, "anon-funding", "warning", "Funding/acknowledgement disclosure \"" + m[0].trim() + "\" can reveal the authors; move it to the camera-ready version.");
    });

    // Repository / personal URLs
    scanLines(f, /(https?:\/\/)?(www\.)?(github\.com|gitlab\.com|bitbucket\.org|huggingface\.co|gitee\.com)\/[A-Za-z0-9_.-]+[^\s{}]*/gi, (m, i) => {
      push(issues, f, i, "anon-repo-url", "error", "Non-anonymous repository URL \"" + m[0].replace(/[.,;:]+$/, "") + "\" reveals the owner account. Use an anonymized link (e.g. anonymous.4open.science).");
    });
    scanLines(f, /(https?:\/\/)?[A-Za-z0-9-]+\.(github\.io|gitlab\.io)[^\s{}]*/gi, (m, i) => {
      push(issues, f, i, "anon-personal-url", "warning", "Personal pages URL \"" + m[0] + "\" may identify the authors.");
    });
    scanLines(f, /https?:\/\/(www\.)?[A-Za-z0-9.-]*\b(edu|ac\.[a-z]{2}|edu\.[a-z]{2})\/~[^\s{}]*/gi, (m, i) => {
      push(issues, f, i, "anon-personal-url", "warning", "Personal/university homepage \"" + m[0] + "\" may identify the authors.");
    });

    // Self-identifying phrasing
    scanLines(f, /\b(in our previous work|in our prior work|we previously proposed|our earlier (paper|work)|our previous (paper|work)|in our earlier work|our lab at|as we (have )?shown in our|extending our previous|our prior (paper|study))\b/gi, (m, i) => {
      push(issues, f, i, "anon-self-reference", "warning", "Self-identifying phrasing \"" + m[0] + "\": cite your own prior work in the third person (e.g. \"Smith et al. [3] proposed\").");
    });

    // PDF metadata
    scanLines(f, /pdfauthor\s*=\s*\{?([^,}\n]*)/gi, (m, i) => {
      if (ANON_PLACEHOLDER.test(m[1]) || !m[1].trim()) return;
      push(issues, f, i, "anon-pdf-metadata", "error", "PDF metadata pdfauthor=\"" + m[1].trim() + "\" leaks the author name.");
    });
    scanLines(f, /\\pdfinfo\s*\{[\s\S]*?\/Author\s*\(([^)]*)\)/gi, (m, i) => {
      if (ANON_PLACEHOLDER.test(m[1]) || !m[1].trim()) return;
      push(issues, f, i, "anon-pdf-metadata", "error", "PDF metadata /Author (" + m[1].trim() + ") leaks the author name.");
    });
    scanLines(f, /pdfcreator\s*=\s*\{?([^,}\n]*)/gi, () => {});
  }
  return issues;
}
