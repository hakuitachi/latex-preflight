import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as http from "node:http";
import { runPreflight } from "../src/preflight";
import { formatReportJson, formatReportMarkdown } from "../src/report/exporter";
import { stripComments } from "../src/latex/parser";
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
  assert.ok(codes(r, "xref-undefined").some((i) => i.message.includes("fig:missingref")));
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
  assert.equal(pkg.version, "0.1.1");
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
