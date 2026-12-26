#!/usr/bin/env node
// Keeps every VRD on one page frame. Pages differ only in THEME (per project), FEATURE (per feature) and their <title>.
// check also runs THEME, KIT and FEATURE in Node: the page's own data check, and every mock, without a browser.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), "..", "templates", "VRD.html");
const USAGE = `Usage:
  node vrd.mjs new   <page.html> [--theme theme.js]     copy the template to a new page
  node vrd.mjs sync  <page.html>... [--theme theme.js]  rebuild pages on the template; keep each page's FEATURE, title and THEME
  node vrd.mjs check <page.html>... [--theme theme.js]  run the page's data check and mocks; fail if its frame or THEME drifted
With --theme, each command warns when a design file in THEME.source changed after theme.js.`;

const fail = msg => { console.error(msg); process.exit(1); };
const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
// when a file last changed: its last commit while git has it unchanged, else its file date
const changed = file => {
  try {
    const t = git("status", "--porcelain", "--", file) ? "" : git("log", "-1", "--format=%ct", "--", file);
    if (t) return +t * 1000;
  } catch {}
  return statSync(file).mtimeMs;
};
// THEME.source names the design files, as paths from the folder vrd.mjs runs in; a newer one means theme.js is out of date
const staleTheme = (file, source) => {
  const paths = String(source ?? "").split(/[\s,;()]+/).filter(p => /[./]/.test(p) && existsSync(p) && statSync(p).isFile());
  if (!paths.length) return console.warn(`${file}: its source names no file found from here, so no one can tell when it is out of date. List the design files as paths from the project root.`);
  const at = changed(file), newer = paths.filter(p => changed(p) > at);
  if (newer.length) console.warn(`${file}: may be out of date: ${newer.join(", ")} changed after it. Read the design system again (SKILL.md, step 1), then run sync --theme.`);
};
const read = file => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const block = id => new RegExp(`(<script id="${id}">\\n)([\\s\\S]*?)(\\n</script>)`);
const OWN_HEAD = [/<title>[\s\S]*?<\/title>/, /<meta name="description"[^>]*>/];
const part = (html, id, page) => {
  const m = html.match(block(id));
  if (!m) throw new Error(`${page}: no <script id="${id}"> block.`);
  return m[2];
};
const put = (html, id, body, page) => {
  if (!block(id).test(html)) throw new Error(`${page}: no <script id="${id}"> block.`);
  return html.replace(block(id), (_, open, __, close) => open + body + close);
};
const version = html => (html.match(/<meta name="generator" content="VRD ([^"]+)">/) || [])[1] || "unknown";
const frame = (html, page) => {
  let h = put(put(html, "vrd-theme", "", page), "vrd-feature", "", page).replace(/<meta name="generator"[^>]*>/, "");
  for (const r of OWN_HEAD) h = h.replace(r, "");
  return h;
};

// runs the page's THEME, KIT and FEATURE blocks with a tiny document stub, then KIT's data check and every mock
function dataCheck(html, page) {
  const el = () => ({ append() {}, style: {} });
  const ctx = vm.createContext({ document: { createElement: el, head: el() }, console: { log() {}, warn() {}, error() {} } });
  for (const id of ["vrd-theme", "vrd-kit", "vrd-feature"]) {
    try {
      new vm.Script(part(html, id, page), { filename: `${page} <${id}>` }).runInContext(ctx, { timeout: 5000 });
    } catch (e) {
      return [`${id}: ${e.message}`];
    }
  }
  return vm.runInContext(`(()=>{let F;try{F=FEATURE}catch(e){}const p=VRD.problems(F);
    ((F&&F.steps)||[]).forEach((s,i)=>Object.entries(s.v||{}).forEach(([k,v])=>{try{if(typeof v.mock==="function")v.mock()}
    catch(e){p.push("Step "+(i+1)+", "+k+": the mock failed: "+e.message)}}));return p})()`, ctx, { timeout: 5000 });
}

const args = process.argv.slice(2);
const cmd = args.shift();
let theme;
const t = args.indexOf("--theme");
if (t >= 0) {
  const file = args[t + 1];
  if (!file) fail(USAGE);
  if (!existsSync(file)) fail(`${file}: no such theme file.`);
  theme = read(file).trim();
  try {
    if (/<\/script/i.test(theme)) throw new Error("it must not contain </script>");
    if (vm.runInNewContext(`${theme}\n;typeof THEME==="object"&&THEME!==null`, {}, { timeout: 2000 }) !== true) throw new Error('it must define "const THEME={…}"');
  } catch (e) {
    fail(`${file}: not a usable theme: ${e.message}`);
  }
  staleTheme(file, vm.runInNewContext(`${theme}\n;THEME.source`, {}, { timeout: 2000 }));
  args.splice(t, 2);
}
if (!["new", "sync", "check"].includes(cmd) || !args.length) fail(USAGE);
const tpl = read(TEMPLATE);

if (cmd === "new") {
  const [page] = args;
  if (existsSync(page)) fail(`${page} exists. One VRD per feature: update it, or run sync.`);
  mkdirSync(dirname(page), { recursive: true });
  writeFileSync(page, theme ? put(tpl, "vrd-theme", theme, TEMPLATE) : tpl);
  console.log(`${page}: new VRD ${version(tpl)}${theme ? ", THEME set" : ""}. Now replace its FEATURE block.`);
}

for (const page of cmd === "new" ? [] : args) {
  try {
    if (!existsSync(page)) throw new Error(`${page}: no such file.`);
    const html = read(page);
    if (cmd === "sync") {
      let out = put(tpl, "vrd-feature", part(html, "vrd-feature", page), TEMPLATE);
      out = put(out, "vrd-theme", theme ?? part(html, "vrd-theme", page), TEMPLATE);
      for (const r of OWN_HEAD) {
        const m = html.match(r);
        if (m) out = out.replace(r, () => m[0]);
      }
      writeFileSync(page, out);
      console.log(`${page}: rebuilt on VRD ${version(tpl)} (was ${version(html)}).`);
    } else {
      const probs = [];
      if (frame(html, page) !== frame(tpl, TEMPLATE)) probs.push(`the frame differs from the VRD ${version(tpl)} template (page: ${version(html)}). Run sync.`);
      if (theme && part(html, "vrd-theme", page).trim() !== theme) probs.push("THEME differs from theme.js. Run sync --theme.");
      probs.push(...dataCheck(html, page));
      if (probs.length) {
        process.exitCode = 1;
        probs.forEach(p => console.error(`${page}: ${p}`));
      } else console.log(`${page}: OK`);
    }
  } catch (e) {
    process.exitCode = 1;
    console.error(e.message);
  }
}
