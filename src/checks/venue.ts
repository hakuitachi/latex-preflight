import { findCommands, lineOf } from "../latex/parser";
import { Issue, SourceFile, Venue } from "../latex/types";

export const DOUBLE_BLIND_VENUES: Venue[] = ["neurips", "cvpr", "icml"];

export interface VenueInfo {
  venue: Venue;
  detected: string[];
  cameraReady: boolean;
  reviewMode: boolean;
}

function all(files: SourceFile[]): string {
  return files.map((f) => f.text).join("\n");
}

function firstLoc(files: SourceFile[], re: RegExp): { file: SourceFile; index: number } | null {
  for (const f of files) {
    const m = re.exec(f.text);
    if (m) return { file: f, index: m.index };
  }
  return null;
}

function issue(loc: { file: SourceFile; index: number } | null, files: SourceFile[], code: string, severity: Issue["severity"], message: string): Issue {
  const f = loc?.file ?? files[0];
  return { code, category: "venue", severity, message, file: f.relPath, line: loc ? lineOf(f.text, loc.index) : 1, tier: "pro" };
}

export function detectVenueFlags(files: SourceFile[], venue: Venue): VenueInfo {
  const src = all(files);
  const detected: string[] = [];
  let cameraReady = false;
  let reviewMode = false;
  const pkg = (name: string) => new RegExp("\\\\(usepackage|documentclass)\\s*(\\[[^\\]]*\\])?\\s*\\{[^}]*" + name + "[^}]*\\}");
  const optsOf = (name: string): string => {
    const m = pkg(name).exec(src);
    if (m) detected.push(m[0].replace(/\s+/g, " "));
    return m?.[2] ?? "";
  };
  switch (venue) {
    case "neurips": {
      const o = optsOf("neurips_\\w+");
      cameraReady = /\b(final|preprint|nonatbib)\b/.test(o) && !/\bnonfinal\b/.test(o) ? /\b(final|preprint)\b/.test(o) : false;
      reviewMode = detected.length > 0 && !cameraReady;
      break;
    }
    case "cvpr": {
      const o = optsOf("cvpr");
      reviewMode = /\breview\b/.test(o);
      cameraReady = detected.length > 0 && !reviewMode;
      break;
    }
    case "icml": {
      const o = optsOf("icml\\w*");
      cameraReady = /\b(accepted|preprint)\b/.test(o);
      reviewMode = detected.length > 0 && !cameraReady;
      break;
    }
    case "ieee": {
      optsOf("IEEEtran");
      break;
    }
    case "springer": {
      optsOf("(llncs|svjour\\w*|sn-jnl)");
      break;
    }
    case "elsevier": {
      optsOf("elsarticle");
      break;
    }
    default:
      break;
  }
  return { venue, detected, cameraReady, reviewMode };
}

export function shouldApplyDoubleBlind(files: SourceFile[], venue: Venue, mode: "auto" | "on" | "off"): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  const info = detectVenueFlags(files, venue);
  if (info.cameraReady) return false;
  if (DOUBLE_BLIND_VENUES.includes(venue)) return true;
  // generic/ieee/springer/elsevier: apply if an explicit anonymous marker exists
  return /anonymous/i.test(all(files)) && /\\author/.test(all(files));
}

function abstractWordCount(files: SourceFile[]): { words: number; loc: { file: SourceFile; index: number } } | null {
  for (const f of files) {
    const m = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(f.text);
    if (m) {
      const words = m[1].replace(/\\[A-Za-z]+\*?/g, " ").replace(/[{}$]/g, " ").split(/\s+/).filter(Boolean).length;
      return { words, loc: { file: f, index: m.index } };
    }
    const g = findCommands(f.text, ["abstract"]).find((h) => f.text[h.argsStart] === "{");
    if (g) {
      return null; // handled loosely; skip
    }
  }
  return null;
}

const ABSTRACT_ADVISORY: Partial<Record<Venue, number>> = {
  neurips: 250,
  icml: 250,
  cvpr: 300,
  ieee: 250,
  elsevier: 250,
  springer: 250,
  generic: 300,
};

export function checkVenue(files: SourceFile[], venue: Venue, graphics: { target: string; resolved?: string; file: SourceFile; line: number }[]): Issue[] {
  const issues: Issue[] = [];
  const info = detectVenueFlags(files, venue);
  const src = all(files);

  if (venue !== "generic" && info.detected.length === 0) {
    issues.push(issue(null, files, "venue-template-missing", "warning", "Venue preset \"" + venue + "\" selected, but the expected class/style file was not found in the scanned sources."));
  }

  if (venue === "neurips" && info.detected.length > 0) {
    const loc = firstLoc(files, /neurips_\w+/);
    if (info.reviewMode) {
      issues.push(issue(loc, files, "venue-neurips-review", "info", "NeurIPS style loaded without [final]/[preprint]: treated as double-blind submission; anonymity audit applied."));
    } else {
      issues.push(issue(loc, files, "venue-neurips-camera-ready", "info", "NeurIPS style loaded with [final] or [preprint]: treated as camera-ready/preprint; anonymity audit skipped in auto mode."));
    }
  }
  if (venue === "cvpr" && info.detected.length > 0 && !info.reviewMode) {
    issues.push(issue(firstLoc(files, /\{cvpr\}/), files, "venue-cvpr-review-flag", "warning", "CVPR style loaded without the [review] option: author names will be printed. Use \\usepackage[review]{cvpr} for double-blind submission."));
  }
  if (venue === "icml" && info.detected.length > 0 && info.cameraReady) {
    issues.push(issue(firstLoc(files, /icml\w*/), files, "venue-icml-accepted", "info", "ICML style loaded with [accepted]/[preprint]: author block is shown."));
  }
  if (venue === "ieee" && info.detected.length > 0) {
    const loc = firstLoc(files, /IEEEtran/);
    if (/\\documentclass\s*\[[^\]]*\b(draftcls|draftclsnofoot)\b/.test(src)) {
      issues.push(issue(loc, files, "venue-ieee-draft", "warning", "IEEEtran is loaded with a draft class option."));
    }
    if (!/\\begin\{IEEEkeywords\}|\\begin\{keywords\}/.test(src)) {
      issues.push(issue(loc, files, "venue-ieee-keywords", "info", "No IEEEkeywords block found (advisory: most IEEE venues require index terms)."));
    }
  }
  if (venue === "elsevier" && info.detected.length > 0 && !/\\begin\{keyword\}|\\sep/.test(src)) {
    issues.push(issue(firstLoc(files, /elsarticle/), files, "venue-elsevier-keywords", "info", "No elsarticle keyword environment found (advisory)."));
  }
  if (venue === "springer" && info.detected.length > 0 && !/\\keywords\{|\\begin\{keywords\}/.test(src)) {
    issues.push(issue(firstLoc(files, /(llncs|svjour|sn-jnl)/), files, "venue-springer-keywords", "info", "No \\keywords{...} found (advisory)."));
  }

  const abs = abstractWordCount(files);
  const limit = ABSTRACT_ADVISORY[venue];
  if (abs && limit && abs.words > limit) {
    issues.push(issue(abs.loc, files, "venue-abstract-length", "warning", "Abstract has about " + abs.words + " words; advisory limit for " + venue + " is " + limit + " (verify against the current call for papers)."));
  }
  if (!abs && venue !== "generic") {
    const hasAbsCmd = /\\abstract\b/.test(src);
    if (!hasAbsCmd) issues.push(issue(null, files, "venue-abstract-missing", "info", "No abstract environment found in the scanned sources (advisory)."));
  }

  for (const g of graphics) {
    if (g.resolved && /\.(png|jpe?g)$/i.test(g.resolved)) {
      issues.push({
        code: "venue-raster-figure",
        category: "venue",
        severity: "info",
        message: "Raster figure \"" + g.target + "\": plots/diagrams are usually preferred as vector PDF/EPS (advisory).",
        file: g.file.relPath,
        line: g.line,
        tier: "pro",
      });
    }
  }
  return issues;
}
