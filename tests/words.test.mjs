// The words around the code: every place that lists the supported agents names Antigravity,
// and every place that gives the version gives the same one, the newest in the changelog.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NOTICE_TEXT } from "../mods/tabs-asks/engine.js";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const readme = read("README.md"), recipe = read("RECIPE.md"), site = read("site/index.html"), changelog = read("CHANGELOG.md");
const VERSION = "0.6.0";

test("the readme lists Antigravity: headline, requirements, the agents table, classifier and settings", () => {
  assert.match(readme, /<strong>OpenCode<\/strong> and <strong>Antigravity<\/strong>/);
  assert.match(readme, /Antigravity CLI \(`agy`\) 1\.6 or later/);
  assert.match(readme, /^\| Antigravity \| .*plain text.*approvals.*\|$/m);
  assert.match(readme, /then\s+OpenCode, then Antigravity/);
  assert.match(readme, /`"antigravity"` or `"pi"` explicitly/);
  assert.match(readme, /^\| `antigravity_model` \|/m);
});

test("the recipe names Antigravity and the agy CLI it may run", () => {
  assert.match(recipe, /Claude Code, Codex, OpenCode and Antigravity/);
  assert.match(recipe, /`agy`, whichever is installed/);
});

test("the website lists Antigravity: title, descriptions, the hero line, the agents section and the FAQ", () => {
  assert.match(site, /<title>[^<]*Claude Code, Codex, OpenCode and Antigravity[^<]*<\/title>/);
  assert.match(site, /<meta name="description" content="[^"]*OpenCode and Antigravity agents/);
  assert.match(site, /<meta property="og:description" content="[^"]*OpenCode and Antigravity agents/);
  assert.match(site, /<b class="c4">Antigravity<\/b>/);
  assert.match(site, /\.works \.c4 \{ color: var\(--anti\); \}/);
  assert.equal(site.match(/--anti: #[0-9a-f]{6};/g)?.length, 3, "its colour is set for day, night and the forced night theme");
  assert.match(site, /<h3><i style="background:var\(--anti\)"><\/i>Antigravity<\/h3>/);
  assert.match(site, /OpenCode 2 and the Antigravity CLI, mixed freely/);
  assert.doesNotMatch(site, /Claude Code, Codex and OpenCode/, "no list of three is left");
});

test("the website's data for search engines is valid and names Antigravity", () => {
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(site)[1]);
  const app = data.find((d) => d["@type"] === "SoftwareApplication");
  assert.match(app.description, /Antigravity/);
  assert.equal(app.softwareVersion, VERSION);
  const faq = JSON.stringify(data.find((d) => d["@type"] === "FAQPage"));
  assert.match(faq, /Antigravity/);
});

test("the in-app notice lists four agents", () => {
  assert.match(NOTICE_TEXT, /Claude Code, Codex, OpenCode or Antigravity CLI/);
  assert.doesNotMatch(NOTICE_TEXT, /three/);
});

test(`every place that gives the version says ${VERSION}`, () => {
  const newest = /^## (\d+\.\d+\.\d+) · \d{4}-\d\d-\d\d$/m.exec(changelog)?.[1];
  assert.equal(newest, VERSION, "the changelog's newest release");
  assert.doesNotMatch(changelog, /^## Unreleased/m, "nothing is left unreleased above it");
  assert.match(changelog, new RegExp(`## ${VERSION.replace(/\./g, "\\.")}[^#]*\\*\\*Antigravity\\.\\*\\*`), "and it tells about Antigravity");
  assert.match(site, new RegExp(`title="Latest release">v${VERSION.replace(/\./g, "\\.")}</a>`));
  assert.equal(/"softwareVersion": "([^"]+)"/.exec(site)?.[1], VERSION, "and in the website's data");
  assert.doesNotMatch(site, /Latest release">v(?!0\.6\.0)/, "no other version is called the latest");
});
