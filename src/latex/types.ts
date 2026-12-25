export type Severity = "error" | "warning" | "info";

export type Category =
  | "xref"
  | "graphics"
  | "hazard"
  | "project"
  | "anonymity"
  | "venue"
  | "assets"
  | "macros";

export interface Issue {
  code: string;
  category: Category;
  severity: Severity;
  message: string;
  /** Path relative to the project root (POSIX separators). */
  file: string;
  /** 1-based line number. */
  line: number;
  tier: "free" | "pro";
}

export interface SourceFile {
  absPath: string;
  relPath: string;
  /** Original text. */
  raw: string;
  /** Comment-stripped text, same length and line breaks as raw. */
  text: string;
}

export type Venue = "ieee" | "neurips" | "cvpr" | "icml" | "springer" | "elsevier" | "generic";

export interface PreflightOptions {
  tier: "free" | "pro";
  venue: Venue;
  /** Force double-blind audit on/off. "auto" = on for double-blind venues unless camera-ready flags are set. */
  doubleBlind: "auto" | "on" | "off";
}

export interface PreflightResult {
  tier: "free" | "pro";
  venue: Venue;
  doubleBlindApplied: boolean;
  rootFile: string;
  scannedFiles: string[];
  issues: Issue[];
  counts: { error: number; warning: number; info: number };
  readinessScore: number;
  ready: boolean;
}
