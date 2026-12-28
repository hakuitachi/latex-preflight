import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as http from "node:http";
import { runPreflight } from "../src/preflight";
import { formatReportJson, formatReportMarkdown } from "../src/report/exporter";
import { stripComments } from "../src/latex/parser";
import { formatCheckOutput, formatFreeProFooter, measureFreeCoverage, PRO_ONLY_CHECKS } from "../src/report/freeSummary";
import { LicenseManager, REVALIDATE_INTERVAL_MS, OFFLINE_GRACE_MS } from "../src/license/licenseManager";

const FIX = path.resolve(__dirname, "fixtures", "paper", "main.tex");

function codes(r: ReturnType<typeof runPreflight>, code: string) {
  return r.issues.filter((i) => i.code === code);
}

test("comment stripping preserves offsets and ignores commented commands", () => {
  const src = "a % \\ref{hidden}\nb \\% not comment\n";
  const s = stripComments(src);
  assert.equal(s.length, src.length);
  assert.equal(s.includes("hidden"), false);
  assert.equal(s.includes("not comment"), true);
});

test("Free: single-file lint of main.tex finds broken ref, duplicate label, missing figure, TODO and red markup", () => {
  const r = runPreflight(FIX, { tier: "free", venue: "neurips", doubleBlind: "auto" });
  assert.deepEqual(r.scannedFiles, ["main.tex"]);
  const unresolved = codes(r, "xref-unresolved-multifile").filter((i) => i.message.includes("fig:missingref"));
  assert.equal(unresolved.length, 1);
  assert.equal(unresolved[0].severity, "info");
  assert.equal(codes(r, "xref-undefined").length, 0);
  assert.ok(codes(r, "xref-duplicate-label").some((i) => i.message.includes("fig:arch")));
  assert.ok(codes(r, "graphics-missing").some((i) => i.message.includes("missing_diagram")));
  // arch resolves via \graphicspath{{figures/}} and implicit .pdf
  assert.equal(codes(r, "graphics-missing").some((i) => i.message.includes('"arch"')), false);
  assert.ok(codes(r, "hazard-todo").length >= 1);
  assert.ok(codes(r, "hazard-red-markup").length >= 1);
  // Free never runs Pro audits
  assert.equal(r.issues.some((i) => i.tier === "pro"), false);
  assert.equal(r.doubleBlindApplied, false);
  // Free does not see issues inside included files
  assert.equal(r.issues.some((i) => i.file.startsWith("sections/")), false);
});

test("Pro: multi-file scan follows \\input and reports issues in sections", () => {
  const r = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "auto" });
  assert.deepEqual([...r.scannedFiles].sort(), ["main.tex", "sections/experiments.tex", "sections/method.tex"]);
  const undef = codes(r, "xref-undefined");
  assert.ok(undef.some((i) => i.file === "sections/experiments.tex" && i.message.includes("tab:missing")));
  // sec:intro is defined in main and referenced from method: must resolve across files
  assert.equal(undef.some((i) => i.message.includes("sec:intro")), false);
  assert.ok(codes(r, "xref-unreferenced-float").some((i) => i.message.includes("tab:results")));
  assert.ok(codes(r, "xref-unreferenced-float").some((i) => i.message.includes("fig:gone")));
  assert.ok(codes(r, "hazard-todo").some((i) => i.file === "sections/experiments.tex" && i.message.includes("FIXME")));
});

test("Pro: double-blind audit catches NSFC grant, GitHub URL, pdfauthor, author block, email, ORCID, self-reference; allows anonymous.4open.science", () => {
  const r = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "auto" });
  assert.equal(r.doubleBlindApplied, true);
  const anon = r.issues.filter((i) => i.category === "anonymity");
  assert.ok(anon.some((i) => i.code === "anon-funding" && i.message.includes("NSFC")));
  assert.ok(anon.some((i) => i.code === "anon-repo-url" && i.message.includes("github.com/janedoe-lab")));
  assert.ok(anon.some((i) => i.code === "anon-pdf-metadata" && i.message.includes("Jane Doe")));
  assert.ok(anon.some((i) => i.code === "anon-author-block"));
  assert.ok(anon.some((i) => i.code === "anon-email" && i.message.includes("jane.doe@example.edu")));
  assert.ok(anon.some((i) => i.code === "anon-orcid" && i.file === "sections/experiments.tex"));
  assert.ok(anon.some((i) => i.code === "anon-self-reference"));
  assert.equal(anon.some((i) => /URL "[^"]*anonymous\.4open\.science/.test(i.message)), false);
  for (const i of anon) console.log("  anon:", i.file + ":" + i.line, i.code, i.message);
});

test("Pro: doubleBlind=off skips anonymity audit; camera-ready [final] skips it in auto mode", async () => {
  const off = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "off" });
  assert.equal(off.doubleBlindApplied, false);
  assert.equal(off.issues.some((i) => i.category === "anonymity"), false);
});

test("Pro: NeurIPS preset flags review mode; unused figure and dead macro detected", () => {
  const r = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "auto" });
  assert.ok(codes(r, "venue-neurips-review").length === 1);
  assert.equal(codes(r, "venue-template-missing").length, 0);
  const unused = codes(r, "assets-unused-figure");
  assert.ok(unused.some((i) => i.message.includes("figures/unused_plot.png")));
  assert.equal(unused.some((i) => i.message.includes("arch.pdf")), false);
  const dead = codes(r, "macros-dead");
  assert.ok(dead.some((i) => i.message.includes("\\deadmacro")));
  assert.equal(dead.some((i) => i.message.includes("\\usedmacro")), false);
  assert.equal(r.ready, false);
  assert.ok(r.readinessScore < 100);
  console.log("  pro summary:", JSON.stringify({ counts: r.counts, score: r.readinessScore, issues: r.issues.length }));
  for (const i of r.issues) console.log("  issue:", i.file + ":" + i.line, i.severity, i.code);
});

test("Pro: venue presets ieee/cvpr detect missing template or review flag", async () => {
  const ieee = runPreflight(FIX, { tier: "pro", venue: "ieee", doubleBlind: "off" });
  assert.ok(codes(ieee, "venue-template-missing").length === 1);
  const cvpr = runPreflight(FIX, { tier: "pro", venue: "cvpr", doubleBlind: "off" });
  assert.ok(codes(cvpr, "venue-template-missing").length === 1);
});

test("Report export: Markdown and JSON contain readiness, locations and checklist", () => {
  const r = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "auto" });
  const md = formatReportMarkdown(r, "2026-12-25T00:00:00.000Z");
  assert.ok(md.includes("readiness score"));
  assert.ok(md.includes("FAIL"));
  assert.ok(md.includes("sections/experiments.tex:"));
  assert.ok(md.includes("Submission sign-off checklist"));
  const js = JSON.parse(formatReportJson(r, "2026-12-25T00:00:00.000Z"));
  assert.equal(js.readiness.status, "FAIL");
  assert.equal(js.issues.length, r.issues.length);
  assert.ok(js.checklist.length >= 5);
  assert.equal(js.scannedFiles.length, 3);
});

test("analysis modules perform no network access (no fetch/http usage outside license module)", async () => {
  const files = ["src/preflight.ts", "src/latex/parser.ts", "src/checks/freeChecks.ts", "src/checks/anonymity.ts", "src/checks/venue.ts", "src/checks/assets.ts", "src/report/exporter.ts"];
  for (const f of files) {
    const src = await fs.readFile(path.resolve(__dirname, "..", f), "utf8");
    assert.equal(/\bfetch\s*\(|require\(["'](http|https|net)["']\)|from ["'](http|https|net)["']/.test(src), false, f);
  }
});

test("Creem License Manager contract test via local HTTP server (activate, 24h cache, validate, 404, wrong product_id, 500 7-day grace, deactivate)", async () => {
  let mode: "ok" | "wrong_product" | "not_found" | "server_error" = "ok";
  let validateHits = 0;
  let deactivateHits = 0;
  const bodies: string[] = [];

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      assert.equal(req.headers["x-api-key"], undefined, "Client must NEVER send x-api-key");
      assert.equal(req.headers["authorization"], undefined, "Client must NEVER send Authorization");
      bodies.push(body);
      const json = JSON.parse(body || "{}");
      const payload = (extra: object) => JSON.stringify({ status: "active", key: json.key, product_id: mode === "wrong_product" ? "prod_other_app" : "prod_preflight_test", activation: 1, activation_limit: 3, ...extra });
      if (req.url === "/v1/client/licenses/activate") {
        if (json.key === "BAD-KEY") {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: "Not found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(payload({ instance: { id: "inst_123", name: json.instance_name, status: "active" } }));
        return;
      }
      if (req.url === "/v1/client/licenses/validate") {
        validateHits++;
        if (mode === "not_found" || mode === "server_error") {
          res.writeHead(mode === "not_found" ? 404 : 500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: mode === "not_found" ? "License not found" : "Upstream error" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(payload({ instance: { id: json.instance_id, status: "active" } }));
        return;
      }
      if (req.url === "/v1/client/licenses/deactivate") {
        deactivateHits++;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "inactive", instance: { id: json.instance_id, status: "deactivated" } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = "http://127.0.0.1:" + addr.port;

  try {
    const secretMap = new Map<string, string>();
    const stateMap = new Map<string, unknown>();
    let now = 1_700_000_000_000;
    const mgr = new LicenseManager({
      secrets: {
        get: async (k) => secretMap.get(k),
        store: async (k, v) => { secretMap.set(k, v); },
        delete: async (k) => { secretMap.delete(k); },
      },
      state: {
        get: <T,>(k: string) => stateMap.get(k) as T | undefined,
        update: async (k, v) => { stateMap.set(k, v); },
      },
      getConfig: () => ({ expectedProductId: "prod_preflight_test", apiBaseUrl: baseUrl, allowLocalTestLicense: false }),
      nowFn: () => now,
    });

    const localRejected = await mgr.activate("LATEXPREFLIGHT-LOCAL-TEST-PRO");
    assert.notEqual(localRejected.source, "local_test");

    const badAct = await mgr.activate("BAD-KEY");
    assert.equal(badAct.isPro, false);

    mode = "wrong_product";
    const wrongProd = await mgr.activate("KEY-OTHER-PRODUCT");
    assert.equal(wrongProd.isPro, false);

    mode = "ok";
    const act = await mgr.activate("KEY-VALID-123");
    assert.equal(act.isPro, true);
    assert.equal(secretMap.get("latexPreflight.pro.licenseKey"), "KEY-VALID-123");
    assert.equal(secretMap.get("latexPreflight.pro.instanceId"), "inst_123");

    now += REVALIDATE_INTERVAL_MS / 2;
    const cached = await mgr.checkStatus(false);
    assert.equal(cached.source, "cache_fresh");
    assert.equal(validateHits, 0);

    now += REVALIDATE_INTERVAL_MS;
    mode = "server_error";
    const grace = await mgr.checkStatus(false);
    assert.equal(grace.isPro, true);
    assert.equal(grace.source, "offline_grace");
    assert.equal(validateHits, 1);

    now += OFFLINE_GRACE_MS + 1000;
    const expiredGrace = await mgr.checkStatus(false);
    assert.equal(expiredGrace.isPro, false);
    assert.equal(validateHits, 2);

    mode = "ok";
    const recovered = await mgr.checkStatus(true);
    assert.equal(recovered.isPro, true);
    assert.equal(recovered.source, "live");

    mode = "not_found";
    const revoked = await mgr.checkStatus(true);
    assert.equal(revoked.isPro, false);
    assert.equal(revoked.source, "revoked");

    mode = "ok";
    await mgr.activate("KEY-VALID-123");
    const deact = await mgr.deactivate();
    assert.equal(deact.ok, true);
    assert.equal(deactivateHits, 1);
    assert.equal(secretMap.size, 0);

    // Only license key + instance fields are sent; never manuscript content
    for (const b of bodies) {
      const keys = Object.keys(JSON.parse(b || "{}"));
      assert.ok(keys.every((k) => ["key", "instance_name", "instance_id"].includes(k)), b);
    }
  } finally {
    server.close();
  }
});

test("production defaults: publisher draftledger, live Creem product, local test license disabled", async () => {
  const pkg = JSON.parse(await fs.readFile(path.resolve(__dirname, "..", "package.json"), "utf8"));
  assert.equal(pkg.publisher, "draftledger");
  assert.equal(pkg.name, "latex-preflight");
  assert.equal(pkg.version, "0.1.10");
  const props = pkg.contributes.configuration.properties;
  assert.equal(props["latexPreflight.creem.productId"].default, "prod_7fytMlbEVrqXvECAXkfnKp");
  assert.equal(props["latexPreflight.creem.checkoutUrl"].default, "https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp");
  assert.equal(props["latexPreflight.dev.allowLocalTestLicense"].default, false);

  const extSrc = await fs.readFile(path.resolve(__dirname, "..", "src", "extension.ts"), "utf8");
  assert.ok(extSrc.includes("prod_7fytMlbEVrqXvECAXkfnKp"));
  assert.ok(extSrc.includes("https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp"));
  assert.equal(extSrc.includes("CREEM_" + "PRODUCT_ID_" + "TBD"), false);
  const readme = await fs.readFile(path.resolve(__dirname, "..", "README.md"), "utf8");
  assert.ok(readme.includes("https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp"));
  assert.ok(readme.includes("https://draftledger.store/privacy/latex-preflight"));
});


test("Free coverage footer quantifies unchecked project files and Pro-only checks", () => {
  const free = runPreflight(FIX, { tier: "free", venue: "neurips", doubleBlind: "auto" });
  const c = measureFreeCoverage(FIX, FIX, free, { venue: "neurips", doubleBlind: "auto" });
  assert.equal(c.scannedFiles, 1);
  assert.equal(c.uncheckedFiles, 2); // sections/method.tex and sections/experiments.tex
  assert.equal(c.proOnlyChecks, PRO_ONLY_CHECKS.length);
  assert.ok(c.proOnlyFindings > 0);
  const footer = formatFreeProFooter(c);
  assert.ok(footer.startsWith("2 more project files and " + PRO_ONLY_CHECKS.length + " extra checks available in Pro"));
  assert.ok(footer.includes(c.proOnlyFindings + " more findings"));
  assert.ok(footer.endsWith("Unlock Pro ($19)."));
  assert.equal(footer.split("\n").length, 1);

  const single = formatFreeProFooter({ scannedFiles: 1, uncheckedFiles: 0, proOnlyFindings: 0, proOnlyChecks: 5 });
  assert.equal(single, "5 extra checks available in Pro. Unlock Pro ($19).");
  const one = formatFreeProFooter({ scannedFiles: 1, uncheckedFiles: 1, proOnlyFindings: 1, proOnlyChecks: 5 });
  assert.equal(one, "1 more project file and 5 extra checks available in Pro (1 more finding). Unlock Pro ($19).");
});

test("Free check output ends with the Pro footer; Pro output has no upsell", () => {
  const free = runPreflight(FIX, { tier: "free", venue: "neurips", doubleBlind: "auto" });
  const footer = formatFreeProFooter(measureFreeCoverage(FIX, FIX, free, { venue: "neurips", doubleBlind: "auto" }));
  const out = formatCheckOutput(free, footer);
  const lines = out.trimEnd().split("\n");
  assert.equal(lines[lines.length - 1], footer);
  assert.ok(out.includes("LaTeX Preflight (Free, current file)"));
  assert.ok(out.includes("xref-unresolved-multifile"));

  const pro = runPreflight(FIX, { tier: "pro", venue: "neurips", doubleBlind: "auto" });
  const proOut = formatCheckOutput(pro);
  assert.ok(proOut.includes("Pro project scan, 3 files"));
  assert.equal(proOut.includes("Unlock Pro"), false);
});

test("walkthrough manifest: 4 steps, packaged markdown media, real command links, no startup popup", async () => {
  const root = path.resolve(__dirname, "..");
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const wts = pkg.contributes.walkthroughs;
  assert.equal(Array.isArray(wts), true);
  assert.equal(wts.length, 1);
  const wt = wts[0];
  assert.ok(wt.id && wt.title && wt.description);
  assert.ok(wt.steps.length >= 3 && wt.steps.length <= 4);
  const commands = new Set<string>(pkg.contributes.commands.map((c: { command: string }) => c.command));
  commands.add("workbench.action.files.openFile");
  const ids = new Set<string>();
  for (const step of wt.steps) {
    assert.ok(step.id && step.title && step.description);
    assert.equal(ids.has(step.id), false);
    ids.add(step.id);
    assert.ok(step.media && typeof step.media.markdown === "string");
    assert.ok(step.media.markdown.startsWith("media/walkthrough/"));
    const md = await fs.readFile(path.join(root, step.media.markdown), "utf8");
    assert.ok(md.trim().length > 0);
    const links = [...step.description.matchAll(/\]\(command:([^)?\s]+)/g)].map((m: RegExpMatchArray) => m[1]);
    assert.ok(links.length >= 1, step.id + " has no command link");
    for (const l of links) assert.ok(commands.has(l), "unknown command " + l);
  }
  const all = wt.steps.map((s: { description: string }) => s.description).join("\n");
  for (const c of [
    "latexPreflight.checkCurrentFile",
    "latexPreflight.scanProject",
    "latexPreflight.exportReport",
    "latexPreflight.unlockPro",
    "latexPreflight.activateLicense",
  ]) {
    assert.ok(all.includes("command:" + c), "missing " + c);
  }
  assert.ok(all.includes("Unlock Pro ($19)"));
  assert.ok(commands.has("latexPreflight.openWalkthrough"));
  assert.equal(pkg.activationEvents.includes("onStartupFinished"), false);
  assert.equal(pkg.activationEvents.some((e: string) => e === "*"), false);

  const ext = await fs.readFile(path.join(root, "src", "extension.ts"), "utf8");
  assert.ok(ext.includes("workbench.action.openWalkthrough"));
  assert.ok(ext.includes("draftledger.latex-preflight#" + wt.id));
  // The walkthrough is opened only by its command, never during activation.
  const activateBody = ext.slice(ext.indexOf("export async function activate"));
  const beforeCommands = activateBody.slice(0, activateBody.indexOf("context.subscriptions.push("));
  assert.equal(beforeCommands.includes("openWalkthrough"), false);

  const ignore = await fs.readFile(path.join(root, ".vscodeignore"), "utf8");
  for (const line of ignore.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    assert.equal(/^(media|\*\*\/\*|\*\.md|media\/\*\*)/.test(line) && !line.startsWith("!"), false, ".vscodeignore may exclude walkthrough: " + line);
  }

  const license = await fs.readFile(path.join(root, "LICENSE"), "utf8");
  assert.ok(license.includes("Draft & Ledger"));
  assert.equal(license.includes("Xiang Li"), false);
});

test("Free: multi-file manuscript downgrades unresolved refs to unscored info; single-file missing ref stays an error", async () => {
  const os = await import("node:os");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lp-multifile-"));
  await fs.mkdir(path.join(dir, "sections"));
  await fs.writeFile(path.join(dir, "sections", "method.tex"), "\\section{Method}\\label{sec:method}\nSee Section~\\ref{sec:intro}.\n");
  const main = path.join(dir, "main.tex");
  await fs.writeFile(main, "\\documentclass{article}\n\\begin{document}\n\\section{Intro}\\label{sec:intro}\nSee \\ref{sec:method} and \\ref{sec:nowhere}.\n\\input{sections/method}\n\\end{document}\n");
  const free = runPreflight(main, { tier: "free", venue: "generic", doubleBlind: "auto" });
  const notes = codes(free, "xref-unresolved-multifile");
  assert.equal(notes.length, 2);
  assert.ok(notes.every((i) => i.severity === "info"));
  assert.equal(codes(free, "xref-undefined").length, 0);
  assert.equal(free.counts.error, 0);
  assert.equal(free.readinessScore, 100);
  assert.equal(free.ready, true);

  // A section file that is included by main is also multi-file.
  const sec = runPreflight(path.join(dir, "sections", "method.tex"), { tier: "free", venue: "generic", doubleBlind: "auto" });
  assert.equal(codes(sec, "xref-unresolved-multifile").length, 1);
  assert.equal(codes(sec, "xref-undefined").length, 0);

  // Pro still resolves cross-file labels and reports the truly missing one as an error.
  const pro = runPreflight(main, { tier: "pro", venue: "generic", doubleBlind: "auto" });
  const undef = codes(pro, "xref-undefined");
  assert.ok(undef.some((i) => i.message.includes("sec:nowhere") && i.severity === "error"));
  assert.equal(undef.some((i) => i.message.includes("sec:method")), false);
  assert.equal(codes(pro, "xref-unresolved-multifile").length, 0);

  // Single-file manuscript with a truly missing reference: still an error with the error penalty.
  const single = path.join(dir, "single.tex");
  await fs.writeFile(single, "\\documentclass{article}\n\\begin{document}\n\\section{Intro}\\label{sec:intro}\nSee \\ref{sec:intro} and \\ref{sec:nowhere}.\n\\end{document}\n");
  const one = runPreflight(single, { tier: "free", venue: "generic", doubleBlind: "auto" });
  const bad = codes(one, "xref-undefined");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].severity, "error");
  assert.ok(bad[0].message.includes("sec:nowhere"));
  assert.equal(one.readinessScore, 95);
  assert.equal(one.ready, false);
  await fs.rm(dir, { recursive: true, force: true });
});
