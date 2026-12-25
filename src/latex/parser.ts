import * as fs from "fs";
import * as path from "path";
import { SourceFile } from "./types";

/** Replace LaTeX comments (% not preceded by an odd number of backslashes) with spaces, preserving offsets. */
export function stripComments(src: string): string {
  const out = src.split("");
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "%") {
      while (i < src.length && src[i] !== "\n") {
        out[i] = " ";
        i++;
      }
      continue;
    }
    // Blank out verbatim-like environments so their contents are not linted.
    if (c === "\\") { i++; continue; }
    i++;
  }
  let s = out.join("");
  s = s.replace(/\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}/g, (m) =>
    m.replace(/[^\n]/g, " ")
  );
  return s;
}

export function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

export interface Group {
  content: string;
  start: number; // index of content start
  end: number; // index after closing brace
}

/** Read a balanced {...} group starting at or after `from` (skipping whitespace). Returns null if none. */
export function readGroup(text: string, from: number): Group | null {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return { content: text.slice(i + 1, j), start: i + 1, end: j + 1 };
    }
  }
  return null;
}

/** Skip optional [...] arguments and whitespace, return index. */
export function skipOptional(text: string, from: number): number {
  let i = from;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text[i] === "[") {
      let depth = 0;
      let j = i;
      for (; j < text.length; j++) {
        if (text[j] === "\\") { j++; continue; }
        if (text[j] === "[") depth++;
        else if (text[j] === "]") {
          depth--;
          if (depth === 0) break;
        }
      }
      i = j + 1;
      continue;
    }
    if (text[i] === "*") { i++; continue; }
    return i;
  }
}

export interface CommandHit {
  name: string;
  index: number; // index of backslash
  argsStart: number; // index after command name and optional args
}

/** Find all \\name occurrences (exact command name match). */
export function findCommands(text: string, names: string[]): CommandHit[] {
  const hits: CommandHit[] = [];
  const re = /\\([A-Za-z@]+)\*?/g;
  let m: RegExpExecArray | null;
  const set = new Set(names);
  while ((m = re.exec(text))) {
    if (set.has(m[1])) {
      hits.push({ name: m[1], index: m.index, argsStart: skipOptional(text, m.index + m[0].length) });
    }
  }
  return hits;
}

export function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

export function loadSource(absPath: string, rootDir: string): SourceFile {
  const raw = fs.readFileSync(absPath, "utf8");
  return {
    absPath,
    relPath: toPosix(path.relative(rootDir, absPath)) || path.basename(absPath),
    raw,
    text: stripComments(raw),
  };
}

const INCLUDE_RE = /\\(input|include|subfile|subfileinclude|InputIfFileExists)\s*\{([^}]*)\}|\\input\s+([^\s{}\\]+)/g;

export interface ProjectLoad {
  files: SourceFile[];
  missing: { from: SourceFile; target: string; line: number }[];
}

/** Recursively load \\input/\\include/\\subfile targets. Only reads local files; never follows paths outside via network. */
export function loadProject(rootAbs: string, recursive: boolean): ProjectLoad {
  const rootDir = path.dirname(rootAbs);
  const files: SourceFile[] = [];
  const missing: ProjectLoad["missing"] = [];
  const seen = new Set<string>();

  const visit = (abs: string) => {
    const norm = path.resolve(abs);
    if (seen.has(norm)) return;
    seen.add(norm);
    const sf = loadSource(norm, rootDir);
    files.push(sf);
    if (!recursive) return;
    INCLUDE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INCLUDE_RE.exec(sf.text))) {
      let target = (m[2] ?? m[3] ?? "").trim();
      if (m[1] === "InputIfFileExists") {
        // first group is filename; fine
      }
      if (!target || target.includes("\\") || target.includes("#")) continue;
      const candidates: string[] = [];
      const bases = [rootDir, path.dirname(norm)];
      for (const b of bases) {
        candidates.push(path.resolve(b, target));
        if (!/\.tex$/i.test(target)) candidates.push(path.resolve(b, target + ".tex"));
      }
      const found = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (found) visit(found);
      else missing.push({ from: sf, target, line: lineOf(sf.text, m.index) });
    }
  };
  visit(rootAbs);
  return { files, missing };
}
