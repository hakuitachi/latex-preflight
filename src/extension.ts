import * as vscode from "vscode";
import * as os from "os";
import * as path from "path";
import * as fs from "fs/promises";
import { runPreflight } from "./preflight";
import { formatReportJson, formatReportMarkdown } from "./report/exporter";
import { formatCheckOutput, formatFreeProFooter, measureFreeCoverage } from "./report/freeSummary";
import { PreflightOptions, PreflightResult, Venue } from "./latex/types";
import { LicenseManager, LicenseConfig } from "./license/licenseManager";

const DEFAULT_PRODUCT_ID = "prod_7fytMlbEVrqXvECAXkfnKp";
const DEFAULT_CHECKOUT_URL = "https://www.creem.io/payment/prod_7fytMlbEVrqXvECAXkfnKp";
const VENUES: Venue[] = ["generic", "ieee", "neurips", "cvpr", "icml", "springer", "elsevier"];

let diagnosticCollection: vscode.DiagnosticCollection;
const ONBOARDING_SEEN_KEY = "latexPreflight.onboarding.seen";
let showFirstInstallHint = false;
let statusBarItem: vscode.StatusBarItem;
let licenseManager: LicenseManager;
let lastResult: { result: PreflightResult; rootAbs: string } | undefined;
let outputChannel: vscode.OutputChannel;

function getConfig() {
  const cfg = vscode.workspace.getConfiguration("latexPreflight");
  const venueRaw = cfg.get<string>("venue", "generic") as Venue;
  const dbRaw = cfg.get<string>("doubleBlind", "auto");
  return {
    venue: VENUES.includes(venueRaw) ? venueRaw : "generic",
    doubleBlind: (["auto", "on", "off"].includes(dbRaw) ? dbRaw : "auto") as PreflightOptions["doubleBlind"],
    checkoutUrl: cfg.get<string>("creem.checkoutUrl", DEFAULT_CHECKOUT_URL),
    licenseConfig: {
      expectedProductId: cfg.get<string>("creem.productId", DEFAULT_PRODUCT_ID),
      apiBaseUrl: cfg.get<string>("creem.apiBaseUrl", "https://api.creem.io"),
      allowLocalTestLicense: cfg.get<boolean>("dev.allowLocalTestLicense", false),
      instanceName: "VS Code (" + os.hostname() + ")",
    } as LicenseConfig,
  };
}

function isTex(doc: vscode.TextDocument): boolean {
  return doc.languageId === "latex" || /\.(tex|ltx)$/i.test(doc.fileName);
}

function activeTexPath(): string | undefined {
  const ed = vscode.window.activeTextEditor;
  if (ed && isTex(ed.document) && ed.document.uri.scheme === "file") return ed.document.uri.fsPath;
  return undefined;
}

/** If the active file is a section without \documentclass, find a root .tex in the same folder that includes it. */
async function findProjectRoot(activeAbs: string): Promise<string> {
  const text = await fs.readFile(activeAbs, "utf8").catch(() => "");
  if (/\\documentclass/.test(text)) return activeAbs;
  const dir = path.dirname(activeAbs);
  const candidates: string[] = [];
  for (const d of [dir, path.dirname(dir)]) {
    try {
      for (const n of await fs.readdir(d)) if (/\.tex$/i.test(n)) candidates.push(path.join(d, n));
    } catch {
      /* ignore */
    }
  }
  candidates.sort((a, b) => Number(!/main|paper|root|ms/i.test(path.basename(a))) - Number(!/main|paper|root|ms/i.test(path.basename(b))));
  for (const c of candidates) {
    if (c === activeAbs) continue;
    const t = await fs.readFile(c, "utf8").catch(() => "");
    if (/\\documentclass/.test(t)) return c;
  }
  return activeAbs;
}

async function publishDiagnostics(result: PreflightResult, rootAbs: string): Promise<void> {
  diagnosticCollection.clear();
  const rootDir = path.dirname(rootAbs);
  const byFile = new Map<string, vscode.Diagnostic[]>();
  for (const i of result.issues) {
    const abs = path.resolve(rootDir, i.file);
    let doc: vscode.TextDocument | undefined;
    try {
      doc = await vscode.workspace.openTextDocument(vscode.Uri.file(abs));
    } catch {
      doc = undefined;
    }
    const lineIdx = doc ? Math.max(0, Math.min(doc.lineCount - 1, i.line - 1)) : 0;
    const range = doc ? doc.lineAt(lineIdx).range : new vscode.Range(0, 0, 0, 0);
    const sev =
      i.severity === "error"
        ? vscode.DiagnosticSeverity.Error
        : i.severity === "warning"
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information;
    const d = new vscode.Diagnostic(range, "[LaTeX Preflight] " + i.message, sev);
    d.source = "LaTeX Preflight";
    d.code = i.code;
    const arr = byFile.get(abs) ?? [];
    arr.push(d);
    byFile.set(abs, arr);
  }
  for (const [abs, diags] of byFile) diagnosticCollection.set(vscode.Uri.file(abs), diags);
}

function pluralWord(n: number, one: string, many: string): string {
  return n + " " + (n === 1 ? one : many);
}

function updateStatusBar(isPro: boolean, r?: PreflightResult): void {
  if (!isPro && !r && showFirstInstallHint) {
    statusBarItem.text = "$(mortar-board) Preflight: Quick Start";
    statusBarItem.tooltip = "New to LaTeX Preflight? Click to open the 4-step Getting Started guide.";
    statusBarItem.command = "latexPreflight.openWalkthrough";
    statusBarItem.show();
    return;
  }
  if (isPro || r) {
    showFirstInstallHint = false;
  }
  const badge = isPro ? "$(verified-filled) Preflight Pro" : "$(checklist) Preflight Free · Unlock Pro ($19)";
  statusBarItem.text = r ? badge + ": " + (r.ready ? "PASS" : "FAIL") + " " + r.readinessScore + "/100" : badge;
  statusBarItem.tooltip = isPro
    ? "LaTeX Preflight Pro active — click to check license status"
    : "LaTeX Preflight Free (current .tex file) — click for Unlock Pro ($19)";
  statusBarItem.command = isPro ? "latexPreflight.checkLicenseStatus" : "latexPreflight.statusBarAction";
  statusBarItem.show();
}

function checkoutUrlWithSource(): string {
  const { checkoutUrl } = getConfig();
  return checkoutUrl + (checkoutUrl.includes("?") ? "&" : "?") + "utm_source=vscode&utm_medium=extension";
}

async function openProCheckout(): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(checkoutUrlWithSource()));
}

/** Quantified Free-tier footer for the current .tex file, or undefined when no .tex file is open. */
async function freeFooterForActiveFile(): Promise<string | undefined> {
  const active = activeTexPath();
  if (!active) return undefined;
  try {
    const cfg = getConfig();
    const free = runPreflight(active, { tier: "free", venue: cfg.venue, doubleBlind: cfg.doubleBlind });
    const root = await findProjectRoot(active);
    return formatFreeProFooter(measureFreeCoverage(active, root, free, { venue: cfg.venue, doubleBlind: cfg.doubleBlind }));
  } catch {
    return undefined;
  }
}

async function promptUpgrade(feature: string): Promise<void> {
  const footer = await freeFooterForActiveFile();
  const choice = await vscode.window.showInformationMessage(
    feature +
      " is a LaTeX Preflight Pro feature ($19 one-time via Creem: multi-file project scan, double-blind anonymization audit, venue presets, unused figures & dead macros, Markdown/JSON report)." +
      (footer ? " " + footer.replace(/ Unlock Pro \(\$19\)\.$/, "") : ""),
    "Unlock Pro ($19)",
    "Enter License Key"
  );
  if (choice === "Unlock Pro ($19)") {
    await openProCheckout();
  } else if (choice === "Enter License Key") {
    await vscode.commands.executeCommand("latexPreflight.activateLicense");
  }
}

async function runAndShow(tier: "free" | "pro"): Promise<void> {
  const active = await resolveTexPath();
  if (!active) return;
  const cfg = getConfig();
  const rootAbs = tier === "pro" ? await findProjectRoot(active) : active;
  const result = runPreflight(rootAbs, { tier, venue: cfg.venue, doubleBlind: cfg.doubleBlind });
  lastResult = { result, rootAbs };
  await publishDiagnostics(result, rootAbs);
  const lic = await licenseManager.checkStatus(false);
  updateStatusBar(lic.isPro, result);
  let footer: string | undefined;
  if (tier === "free" && !lic.isPro) {
    const projectRoot = await findProjectRoot(active);
    footer = formatFreeProFooter(
      measureFreeCoverage(active, projectRoot, result, { venue: cfg.venue, doubleBlind: cfg.doubleBlind })
    );
  }
  outputChannel.clear();
  outputChannel.append(formatCheckOutput(result, footer));
  outputChannel.show(true);
  const summary =
    "LaTeX Preflight (" + (tier === "pro" ? "Pro project scan, " + pluralWord(result.scannedFiles.length, "file", "files") : "Free, current file") + "): " +
    (result.ready ? "PASS" : "FAIL") + " " + result.readinessScore + "/100 — " +
    pluralWord(result.counts.error, "error", "errors") + ", " + pluralWord(result.counts.warning, "warning", "warnings") + ", " + result.counts.info + " info. See Problems panel.";
  vscode.window.showInformationMessage(footer ? summary + " " + footer : summary);
}



const WORKSPACE_EXCLUDE = "**/{node_modules,.git,dist,build,out,bundle,.venv,__pycache__,.next,target}/**";

async function resolveTexPath(): Promise<string | undefined> {
  const active = activeTexPath();
  if (active) return active;
  const files = await vscode.workspace.findFiles("**/*.tex", WORKSPACE_EXCLUDE, 50);
  if (files.length === 0) {
    vscode.window.showWarningMessage("LaTeX Preflight: No .tex file found in workspace. Open a .tex file first.");
    return undefined;
  }
  let targetUri = files[0];
  if (files.length > 1) {
    // Prefer main.tex or root-level files at the top of the picker
    const sorted = [...files].sort((a, b) => {
      const ra = vscode.workspace.asRelativePath(a);
      const rb = vscode.workspace.asRelativePath(b);
      const sa = /(^|[\/])main\.tex$/i.test(ra) ? 0 : ra.includes("/") || ra.includes("\\") ? 2 : 1;
      const sb = /(^|[\/])main\.tex$/i.test(rb) ? 0 : rb.includes("/") || rb.includes("\\") ? 2 : 1;
      return sa - sb || ra.localeCompare(rb);
    });
    const picked = await vscode.window.showQuickPick(
      sorted.map((u) => ({ label: vscode.workspace.asRelativePath(u), uri: u })),
      { placeHolder: "Select a .tex file to check with LaTeX Preflight" }
    );
    if (!picked) return undefined;
    targetUri = picked.uri;
  }
  const doc = await vscode.workspace.openTextDocument(targetUri);
  await vscode.window.showTextDocument(doc, { preview: false });
  return doc.uri.fsPath;
}

async function openSiblingTool(
  extensionId: string,
  runCommand: string,
  listingQuery: string
): Promise<void> {
  const installed = vscode.extensions.getExtension(extensionId);
  if (installed) {
    if (!installed.isActive) {
      await installed.activate();
    }
    await vscode.commands.executeCommand(runCommand);
    return;
  }
  // User-initiated only. Show the listing inside the editor; no popup.
  await vscode.commands.executeCommand("workbench.extensions.search", listingQuery);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  diagnosticCollection = vscode.languages.createDiagnosticCollection("latex-preflight");
  outputChannel = vscode.window.createOutputChannel("LaTeX Preflight");
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  statusBarItem.command = "latexPreflight.statusBarAction";
  licenseManager = new LicenseManager({
    secrets: context.secrets,
    state: context.globalState,
    getConfig: () => getConfig().licenseConfig,
  });
  context.subscriptions.push(diagnosticCollection, statusBarItem, outputChannel);
  if (!context.globalState.get<boolean>(ONBOARDING_SEEN_KEY)) {
    showFirstInstallHint = true;
    await context.globalState.update(ONBOARDING_SEEN_KEY, true);
  }
  const startup = await licenseManager.checkStatus(false);
  updateStatusBar(startup.isPro);

  const requirePro = async (feature: string): Promise<boolean> => {
    const lic = await licenseManager.checkStatus(false);
    if (lic.isPro) return true;
    await promptUpgrade(feature);
    return false;
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("latexPreflight.checkCurrentFile", () => runAndShow("free")),
    vscode.commands.registerCommand("latexPreflight.scanProject", async () => {
      if (await requirePro("Multi-file project scan")) await runAndShow("pro");
    }),
    vscode.commands.registerCommand("latexPreflight.anonymizationAudit", async () => {
      if (!(await requirePro("Double-blind anonymization audit"))) return;
      await runAndShow("pro");
      if (lastResult) {
        const n = lastResult.result.issues.filter((i) => i.category === "anonymity").length;
        vscode.window.showInformationMessage(
          lastResult.result.doubleBlindApplied
            ? "Double-blind audit: " + pluralWord(n, "potential identity leak", "potential identity leaks") + "."
            : "Double-blind audit not applied (camera-ready flags detected or doubleBlind=off)."
        );
      }
    }),
    vscode.commands.registerCommand("latexPreflight.selectVenue", async () => {
      const pick = await vscode.window.showQuickPick(VENUES, { placeHolder: "Select venue preflight preset (Pro checks use it)" });
      if (pick) await vscode.workspace.getConfiguration("latexPreflight").update("venue", pick, vscode.ConfigurationTarget.Global);
    }),
    vscode.commands.registerCommand("latexPreflight.exportReport", async () => {
      if (!(await requirePro("Preflight report export"))) return;
      const active = activeTexPath();
      if (!active && !lastResult) {
        vscode.window.showWarningMessage("LaTeX Preflight: open a .tex file first.");
        return;
      }
      const cfg = getConfig();
      const rootAbs = lastResult?.rootAbs ?? (await findProjectRoot(active!));
      const result = runPreflight(rootAbs, { tier: "pro", venue: cfg.venue, doubleBlind: cfg.doubleBlind });
      const fmt = await vscode.window.showQuickPick(["Markdown", "JSON"], { placeHolder: "Report format" });
      if (!fmt) return;
      const ext = fmt === "JSON" ? "json" : "md";
      const target = path.join(path.dirname(rootAbs), "latex-preflight-report." + ext);
      await fs.writeFile(target, fmt === "JSON" ? formatReportJson(result) : formatReportMarkdown(result), "utf8");
      const doc = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(doc, { preview: true });
    }),
    vscode.commands.registerCommand("latexPreflight.openBooktabsStudio", () =>
      openSiblingTool("draftledger.booktabs-studio", "booktabsStudio.convertToBooktabs", "@id:draftledger.booktabs-studio")
    ),
    vscode.commands.registerCommand("latexPreflight.openCiteCheck", () =>
      openSiblingTool("draftledger.citecheck-bibtex", "citecheck.verifyCurrentFile", "@id:draftledger.citecheck-bibtex")
    ),
    vscode.commands.registerCommand("latexPreflight.unlockPro", async () => {
      await openProCheckout();
    }),
    vscode.commands.registerCommand("latexPreflight.openWalkthrough", async () => {
      if (showFirstInstallHint) {
        showFirstInstallHint = false;
        const lic = await licenseManager.checkStatus(false);
        updateStatusBar(lic.isPro);
      }
      await vscode.commands.executeCommand(
        "workbench.action.openWalkthrough",
        "draftledger.latex-preflight#latexPreflightGettingStarted",
        false
      );
    }),
    vscode.commands.registerCommand("latexPreflight.statusBarAction", async () => {
      const lic = await licenseManager.checkStatus(false);
      updateStatusBar(lic.isPro);
      if (lic.isPro) {
        vscode.window.showInformationMessage("LaTeX Preflight: " + lic.message);
        return;
      }
      const choice = await vscode.window.showQuickPick(
        [
          { label: "Unlock Pro ($19)", description: "One-time purchase on Creem", action: "checkout" },
          { label: "Enter License Key", description: "Activate a key from your Creem receipt", action: "activate" },
          { label: "Check License Status", description: lic.message, action: "status" },
        ],
        { placeHolder: "LaTeX Preflight Free — unlock Pro or activate a license" }
      );
      if (!choice) return;
      if (choice.action === "checkout") {
        await openProCheckout();
      } else if (choice.action === "activate") {
        await vscode.commands.executeCommand("latexPreflight.activateLicense");
      } else if (choice.action === "status") {
        vscode.window.showInformationMessage("LaTeX Preflight: " + lic.message);
      }
    }),
    vscode.commands.registerCommand("latexPreflight.activateLicense", async () => {
      const key = await vscode.window.showInputBox({
        prompt: "Enter your LaTeX Preflight Pro license key (from your Creem receipt email)",
        password: true,
        ignoreFocusOut: true,
      });
      if (!key) return;
      const res = await licenseManager.activate(key);
      updateStatusBar(res.isPro);
      if (res.isPro) vscode.window.showInformationMessage("LaTeX Preflight: " + res.message);
      else vscode.window.showErrorMessage("LaTeX Preflight: " + res.message);
    }),
    vscode.commands.registerCommand("latexPreflight.checkLicenseStatus", async () => {
      const res = await licenseManager.checkStatus(true);
      updateStatusBar(res.isPro);
      vscode.window.showInformationMessage("LaTeX Preflight: " + res.message);
    }),
    vscode.commands.registerCommand("latexPreflight.deactivateLicense", async () => {
      const confirm = await vscode.window.showWarningMessage("Deactivate LaTeX Preflight Pro on this device?", "Deactivate", "Cancel");
      if (confirm !== "Deactivate") return;
      const res = await licenseManager.deactivate();
      updateStatusBar(false);
      if (res.ok) vscode.window.showInformationMessage("LaTeX Preflight: " + res.message);
      else vscode.window.showWarningMessage("LaTeX Preflight: " + res.message);
    })
  );
}

export function deactivate(): void {
  diagnosticCollection?.dispose();
  statusBarItem?.dispose();
  outputChannel?.dispose();
}
