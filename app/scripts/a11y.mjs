/*
 * npm run a11y: the accessibility check every UI change must pass (docs/ARCHITECTURE-CAPTURE.md).
 *   1. ESLint, including the jsx-a11y rules.
 *   2. MaPalette token contrast in the dark and light themes, and the graph views' own colours: 4.5:1 for text, 3:1 for non-text.
 *   3. axe-core (WCAG 2.2 A and AA, and a level-one heading) over every page in the registry of the built app, in both themes.
 * Exits non-zero on any violation. `npm run a11y -- --seed` adds an unlabelled button to each page, to prove it does.
 */
/* global document, window, DataTransfer, DragEvent, location */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import axe from "axe-core";
import { _electron } from "playwright-core";
import { contrastRatio, viewPairs } from "../src/renderer/a11y/tokens.ts";

const require = createRequire(import.meta.url);
// No trailing separator: Electron never gets past "Debugger attached" when its app folder ends in one.
const APP_DIR = join(fileURLToPath(new URL("..", import.meta.url)), ".");
const SEED = process.argv.includes("--seed");
const THEMES = ["dark", "light"];
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * The WCAG rules, plus one heading rule screen reader users lean on. Experimental and deprecated rules stay off, as in
 * axe's defaults, and so does label-content-name-mismatch: a card that is one button cannot repeat all its text in its
 * name.
 */
const RULES = [
  ...axe
    .getRules(WCAG_TAGS)
    .filter((rule) => rule.ruleId !== "label-content-name-mismatch" && !rule.tags.some((tag) => tag === "experimental" || tag === "deprecated"))
    .map((rule) => rule.ruleId),
  "page-has-heading-one",
];

/** Inventory content for axe to read, so the page is checked with devices on it and not only when empty. */
const REPORT = {
  scanner_host: "a11y-fixture",
  networks: ["192.168.1.0/24"],
  hosts: [
    { ip: "192.168.1.1", mac: "00:11:22:33:44:55", vendor: "Acme", device_type: "Router", is_gateway: true, ports: [{ number: 80, service: "http" }] },
    { ip: "192.168.1.20", vendor: "Acme", device_type: "Computer", os_guess: "Windows", is_self: true, ports: [{ number: 445, service: "smb" }] },
    { ip: "192.168.1.30", device_type: "Printer", is_up: false },
  ],
};

const TEXT = 4.5;
const NON_TEXT = 3;
const BACKGROUNDS = ["chrome", "surface"];
/** [foreground, backgrounds, minimum ratio], by MaPalette token. Disabled states and decorative borders are exempt. */
const PAIRS = [
  ["text", [...BACKGROUNDS, "hover", "hover-strong"], TEXT],
  ["muted", BACKGROUNDS, TEXT],
  ["link", BACKGROUNDS, TEXT],
  ["good", BACKGROUNDS, TEXT],
  ["warn", BACKGROUNDS, TEXT],
  ["bad", BACKGROUNDS, TEXT],
  ["other", BACKGROUNDS, TEXT],
  ["on-accent", ["accent", "accent-hover"], TEXT],
  ["control-border", BACKGROUNDS, NON_TEXT],
  ["field-border", BACKGROUNDS, NON_TEXT],
  ["focus", BACKGROUNDS, NON_TEXT],
];

/** Failures that only the kit can fix, each with its MindAttic.Components ticket; remove one when its ticket lands. */
const KNOWN_GAPS = { "dark control-border surface": "M.COMP-T773" };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The --ma-* colours of one theme, read from the kit's palette.css. */
function palette(css, theme) {
  const block = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
  if (!block) throw new Error(`palette.css has no ${theme} theme.`);
  return Object.fromEntries([...block.matchAll(/--ma-([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
}

function checkTokens() {
  const css = readFileSync(require.resolve("@mindattic/electron-tokens/palette.css"), "utf8");
  const failures = [];
  for (const theme of THEMES) {
    const colors = palette(css, theme);
    for (const [fg, backgrounds, minimum] of PAIRS) {
      for (const bg of backgrounds) {
        if (!colors[fg] || !colors[bg]) throw new Error(`palette.css ${theme} theme lacks --ma-${colors[fg] ? bg : fg}.`);
        const ratio = contrast(colors[fg], colors[bg]);
        if (ratio >= minimum) continue;
        const line = `${theme}: --ma-${fg} on --ma-${bg} is ${ratio.toFixed(2)}:1, needs ${String(minimum)}:1`;
        const ticket = KNOWN_GAPS[`${theme} ${fg} ${bg}`];
        if (ticket) console.log(`Known kit gap (${ticket}): ${line}`);
        else failures.push(line);
      }
    }
  }
  for (const { name, front, back, minimum } of viewPairs(palette(css, "dark"))) {
    const ratio = contrastRatio(front, back);
    if (ratio < minimum) failures.push(`graph views: ${name} is ${ratio.toFixed(2)}:1, needs ${String(minimum)}:1`);
  }
  return failures;
}

function run(command) {
  return spawnSync(command, { cwd: APP_DIR, shell: true, stdio: "inherit" }).status === 0;
}

/** Runs axe on what the window shows now, in each theme, and records the violations under `name`. */
async function audit(window_, name, found) {
  for (const theme of THEMES) {
    await window_.evaluate(
      ([t, seed]) => {
        document.documentElement.dataset.theme = t;
        if (seed && !document.querySelector("[data-a11y-seed]")) {
          const button = document.createElement("button");
          button.dataset.a11ySeed = "";
          (document.querySelector("[role=dialog]") ?? document.body).append(button);
        }
      },
      [theme, SEED],
    );
    // Let colour transitions finish, or contrast is read half way between the themes.
    await window_.waitForTimeout(600);
    const violations = await window_.evaluate(async (rules) => {
      const result = await window.axe.run(document, { runOnly: { type: "rule", values: rules } });
      return result.violations.map((v) => ({
        id: v.id,
        help: v.help,
        targets: v.nodes.map((n) => `${n.target.join(" ")}  ${n.any[0]?.message ?? ""}`),
      }));
    }, RULES);
    for (const v of violations) {
      found.push(`${name} (${theme}): ${v.id} - ${v.help}\n    ${v.targets.slice(0, 5).join("\n    ")}`);
    }
    console.log(`axe: ${name} (${theme}): ${String(violations.length)} violation(s)`);
  }
}

/** The states behind a page's own controls: the Network views and settings, the Inventory report and device detail. */
const STATES = {
  "/": async (page, check) => {
    for (const view of ["Nervefield", "Flow", "Matrix", "Sankey", "Pulse"]) {
      await page.getByRole("tab", { name: view, exact: true }).click();
      await check(`/ ${view}`);
    }
    const filter = page.getByRole("searchbox", { name: /^Filter by process/ });
    await filter.fill("matches nothing");
    await page.getByRole("button", { name: /^file sharing/ }).click();
    await check("/ filtered to nothing");
    await page.getByRole("button", { name: "Clear filter" }).first().click();
    await page.getByRole("button", { name: /^Tune/ }).click();
    await check("/ settings");
  },
  "/inventory": async (page, check) => {
    await check("/inventory empty");
    await page.evaluate((json) => {
      const data = new DataTransfer();
      data.items.add(new File([json], "a11y.json", { type: "application/json" }));
      document
        .querySelector(".rn-inv-scroll")
        .dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    }, JSON.stringify(REPORT));
    await page.locator(".rn-inv-host").first().waitFor();
    await check("/inventory report");
    const search = page.getByRole("searchbox", { name: "Search devices" });
    await search.fill("matches nothing");
    await check("/inventory filtered to nothing");
    await search.fill("");
    await page.locator(".rn-inv-host").first().click();
    await page.getByRole("dialog").waitFor();
    await check("/inventory device detail");
  },
};

async function checkPages() {
  const userData = mkdtempSync(join(process.env.ORCH_SCRATCH ?? tmpdir(), "rusnet-a11y-"));
  const found = [];
  let app;
  try {
    app = await _electron.launch({
      executablePath: require("electron"),
      args: [APP_DIR, `--user-data-dir=${userData}`],
      // RUSNET_NO_SCAN: the check reads the UI, it does not sweep the network.
      env: { ...process.env, RUSNET_NO_SCAN: "1" },
    });
    const page = await app.firstWindow();
    await page.waitForFunction(() => document.documentElement.dataset.pages);
    const paths = await page.evaluate(() => JSON.parse(document.documentElement.dataset.pages));
    await page.evaluate(axe.source);
    for (const path of paths) {
      // A page with a path parameter has no address of its own to visit; its STATES entry would have to open it.
      if (path.includes(":") && !STATES[path]) {
        found.push(`${path}: not checked, add a STATES entry that opens it`);
        continue;
      }
      await page.evaluate((to) => {
        location.hash = to;
      }, path);
      await page.waitForTimeout(500);
      const check = (name) => audit(page, name, found);
      await (STATES[path] ? STATES[path](page, check) : check(path));
    }
  } finally {
    await app?.close();
    rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return found;
}

function report(title, failures) {
  console.log(failures.length ? `\n${title}: ${String(failures.length)} failure(s)` : `${title}: ok`);
  for (const failure of failures) console.log(`  ${failure}`);
  return failures.length === 0;
}

const linted = run("npx eslint .");
const tokens = report("Token contrast", checkTokens());
if (!run("npm run build")) process.exit(1);
const pages = report("axe-core", await checkPages());
console.log(`\na11y: ${linted && tokens && pages ? "passed" : "FAILED"}${linted ? "" : " (lint)"}`);
process.exitCode = linted && tokens && pages ? 0 : 1;
