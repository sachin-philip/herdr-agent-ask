// The words around the code: the docs and website agree on the supported agents,
// and every place that gives the version gives the same one, the newest in the changelog.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NOTICE_TEXT } from "../mods/tabs-asks/engine.js";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const readme = read("README.md"), recipe = read("RECIPE.md"), site = read("site/index.html"), changelog = read("CHANGELOG.md");
const VERSION = "0.6.0";

const agents = ["Claude Code", "Codex", "OpenCode", "Antigravity CLI", "Pi"];

test("the readme lists all agents and explains Antigravity CLI and Pi settings", () => {
  const intro = readme.split("## Install")[0];
  assert.deepEqual([...intro.matchAll(/<strong>([^<]+)<\/strong>/g)].map(m => m[1]), agents);
  assert.match(readme, /Antigravity CLI \(`agy`\) 1\.6 or later/);
  assert.match(readme, /^\| Antigravity CLI \| .*plain-text questions.*approvals.*\|$/m);
  assert.match(readme, /^\| Pi \| .*Plain-text questions.*`ask_user_question`.*\|$/m);
  assert.match(readme, /then\s+OpenCode, then Antigravity/);
  assert.match(readme, /`"antigravity"` or `"pi"` explicitly/);
  assert.match(readme, /^\| `antigravity_model` \|/m);
  assert.match(readme, /^\| `pi_model` \|/m);
});

test("the recipe names all agents and distinguishes the opt-in Pi classifier", () => {
  assert.match(recipe, /Claude Code, Codex, OpenCode, Antigravity CLI \(`agy`\) and Pi/);
  assert.match(recipe, /`agy`, whichever is installed/);
  assert.match(recipe, /`"classifier": "pi"`/);
});

test("the website lists all agents in the title, descriptions, hero, agent section and FAQ", () => {
  const headline = /<p class="works">(.*?)<\/p>/s.exec(site)[1];
  const section = /id="agents">(.*?)<\/section>/s.exec(site)[1];
  assert.deepEqual([...headline.matchAll(/<b class="c\d+">([^<]+)<\/b>/g)].map(m => m[1]), agents);
  assert.deepEqual([...section.matchAll(/<\/i>([^<]+)<\/h3>/g)].map(m => m[1]), agents);
  for (const line of [
    /<title>(.*?)<\/title>/.exec(site)[1],
    /<meta name="description" content="([^"]+)"/.exec(site)[1],
    /<meta property="og:description" content="([^"]+)"/.exec(site)[1],
    /Which agents does it work with\?<\/summary><p>(.*?)<\/p>/.exec(site)[1],
  ]) {
    for (const agent of agents) assert.ok(line.includes(agent), `Missing ${agent} in ${line}`);
  }
  for (const [index, key] of [[4, "anti"], [5, "pi"]]) {
    assert.ok(site.includes(`.works .c${index} { color: var(--${key}); }`));
    assert.equal(site.match(new RegExp(`--${key}: #[0-9a-f]{6};`, "g"))?.length, 3, `${key} has a colour in every theme`);
    assert.ok(section.includes(`<i style="background:var(--${key})"></i>${agents[index - 1]}</h3>`));
  }
  assert.doesNotMatch(site, /Claude Code, Codex and OpenCode/, "no list of three is left");
});

test("the website's data for search engines names every agent", () => {
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(site)[1]);
  const app = data.find((d) => d["@type"] === "SoftwareApplication");
  assert.equal(app.description, /<meta name="description" content="([^"]+)"/.exec(site)[1]);
  assert.equal(app.softwareVersion, VERSION);
  const faq = data.find((d) => d["@type"] === "FAQPage");
  const visible = [...site.matchAll(/<summary>(.*?)<\/summary><p>(.*?)<\/p>/gs)]
    .map(([, question, answer]) => [question, answer.replace(/<\/?code>/g, "")]);
  assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), visible);
});

test("the in-app notice lists the automatic classifiers and explains how to select Pi", () => {
  assert.match(NOTICE_TEXT, /Claude Code, Codex, OpenCode or Antigravity CLI/);
  assert.match(NOTICE_TEXT, /Pi .*"classifier": "pi"/);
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
