#!/usr/bin/env node
// Atlas builder: a model (the meaning: boxes, names, which files each group owns) + a scan of the repo (the facts:
// files, imports, outside services) -> one self-contained HTML page.
//
//   node build.mjs <repo>/.atlas/model.json [--out file.html]
//
// The repo is model.repo (relative to the model file), or the folder above .atlas/. The page goes beside the model.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const modelPath = args.find((a) => !a.startsWith("--"));
if (!modelPath) { console.error("usage: node build.mjs <model.json> [--out file.html]"); process.exit(1); }
const model = JSON.parse(fs.readFileSync(modelPath, "utf8"));
const modelDir = path.dirname(path.resolve(modelPath));
const repo = path.resolve(modelDir, (model.repo || "..").replace(/^~/, process.env.HOME));
const outArg = args.indexOf("--out");
const out = outArg > -1 ? path.resolve(args[outArg + 1]) : path.join(modelDir, "atlas.html");

const globRe = (g) => new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*") + "$");
const LANG = { ".ts": "js", ".tsx": "js", ".mts": "js", ".cts": "js", ".js": "js", ".jsx": "js", ".mjs": "js", ".cjs": "js", ".java": "jvm", ".kt": "jvm", ".cls": "jvm", ".trigger": "jvm", ".py": "py" };
// Salesforce Apex reads like Java. .cls is also LaTeX's class file, so Apex only counts inside classes/ (and triggers/).
const APEX_DIR = { ".cls": "classes", ".trigger": "triggers" };
const isApex = (f) => { const d = APEX_DIR[path.extname(f)]; return !!d && f.split("/").slice(0, -1).includes(d); };
const exts = model.extensions || Object.keys(LANG);
const SKIP = ["node_modules", "dist", "build", "target", "out", ".next", "coverage", "__pycache__", "venv", ".venv", "site-packages", "vendor", "Pods", ".gradle"];
const exclude = (model.exclude || []).map(globRe);

// 1. Files
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.name.startsWith(".") || SKIP.includes(e.name) || exclude.some((r) => r.test(rel) || r.test(rel + "/"))) continue;
    if (e.isDirectory()) walk(rel);
    else if (exts.includes(path.extname(e.name)) && !e.name.endsWith(".d.ts") && (!APEX_DIR[path.extname(e.name)] || isApex(rel))) files.push(rel);
  }
})("");
const fileSet = new Set(files);
const src = new Map(files.map((f) => [f, fs.readFileSync(path.join(repo, f), "utf8")]));
const langOf = (f) => (APEX_DIR[path.extname(f)] && !isApex(f) ? undefined : LANG[path.extname(f)]);

// 2. Nodes from the model tree; leaf groups own files by glob (first match in tree order wins)
const nodes = new Map();
const leafRules = [];
(function add(n, parent, depth) {
  if (nodes.has(n.id)) throw new Error(`duplicate id ${n.id}`);
  nodes.set(n.id, { id: n.id, parent, name: n.name, summary: n.summary || "", kind: n.kind || (depth === 1 ? "container" : "group"), depth });
  if (n.paths) leafRules.push({ id: n.id, res: n.paths.map(globRe) });
  if (n.detect) nodes.get(n.id).detect = n.detect;
  if (n.quiet) nodes.get(n.id).quiet = true;
  for (const c of n.children || []) add(c, n.id, depth + 1);
})(model.root, null, 0);
const findModel = (id) => { let hit = null; (function walk(n) { if (n.id === id) hit = n; (n.children || []).forEach(walk); })(model.root); return hit; };
const owner = new Map(), unowned = [];
for (const f of files) {
  const rule = leafRules.find((r) => r.res.some((re) => re.test(f)));
  if (rule) owner.set(f, rule.id); else unowned.push(f);
}

// 3. Imports, per language. Each returns { local: [file], external: [package-ish name] }.
// JS/TS: relative paths and tsconfig "paths" aliases (default "@/" -> repo root).
// An alias key ending in "*" matches a prefix, any other key only itself; the longest key wins.
const aliases = [{ key: "@/", wild: true, pre: "", post: "" }];
try {
  // Comments are stripped outside strings only: path keys such as "@app/*" hold "/*".
  const ts = JSON.parse(fs.readFileSync(path.join(repo, "tsconfig.json"), "utf8").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? "").replace(/,(\s*[}\]])/g, "$1"));
  const base = ts.compilerOptions?.baseUrl || ".";
  for (const [k, v] of Object.entries(ts.compilerOptions?.paths || {})) {
    const target = path.posix.join(base, String(v[0])).replace(/^\.\//, "").replace(/^\.$/, ""), star = target.indexOf("*");
    aliases.push({ key: k.replace(/\*$/, ""), wild: k.endsWith("*"), pre: star < 0 ? target : target.slice(0, star), post: star < 0 ? "" : target.slice(star + 1) });
  }
  aliases.sort((a, b) => b.key.length - a.key.length);
} catch {}
// Salesforce DX: each package directory in sfdx-project.json is one Apex namespace (force-app, 2gp-packages/<name>, …).
let sfdxDirs = [];
try {
  sfdxDirs = JSON.parse(fs.readFileSync(path.join(repo, "sfdx-project.json"), "utf8")).packageDirectories.map((d) => String(d.path).replace(/^\.\//, "").replace(/\/+$/, "").replace(/^\.$/, "")).sort((a, b) => b.length - a.length);
} catch {}
const sfdxRootOf = (f) => sfdxDirs.find((d) => !d || f.startsWith(d + "/")) ?? (f.match(/^(?:(.*?)\/)?main\/default\//) || [])[1] ?? "";
const pickRoot = (list, f) => list && (list.find((x) => x.root === sfdxRootOf(f)) || list[0]).f;
const lwc = new Map(), apexClasses = new Map(); // component name / lowercased class name -> [{ f, root }]
for (const f of files) {
  const m = f.match(/(?:^|\/)lwc\/([^/]+)\/([^/]+)\.(?:js|ts)$/);
  if (m && m[1] === m[2]) (lwc.get(m[1]) || lwc.set(m[1], []).get(m[1])).push({ f, root: sfdxRootOf(f) });
  if (isApex(f) && f.endsWith(".cls")) { const k = path.basename(f, ".cls").toLowerCase(); (apexClasses.get(k) || apexClasses.set(k, []).get(k)).push({ f, root: sfdxRootOf(f) }); }
}
// LWC: "c/fooBar" -> lwc/fooBar/fooBar.js, "@salesforce/apex/[ns.]Class.method" -> Class.cls. Same package root first.
function lwcImport(f, s) {
  let m = s.match(/^c\/(\w+)$/);
  if (m) return pickRoot(lwc.get(m[1]), f);
  m = s.match(/^@salesforce\/apex\/([\w.]+)$/);
  if (m) { const p = m[1].split("."); return pickRoot(apexClasses.get((p.length > 2 ? p[1] : p[0]).toLowerCase()), f); }
  return null;
}
function jsImports(f, text) {
  const specs = [...text.matchAll(/(?:^|\n)\s*(?:import|export)(?!\s+type\b)[^'"`;]*?from\s*['"]([^'"]+)['"]/g), ...text.matchAll(/(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g), ...text.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const local = [], external = [];
  for (const s of specs) {
    const sf = lwcImport(f, s);
    if (sf) { local.push(sf); continue; }
    let base = null;
    if (s.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(f), s));
    else for (const a of aliases) if (a.wild ? s.startsWith(a.key) : s === a.key) { base = path.posix.normalize(a.wild ? a.pre + s.slice(a.key.length) + a.post : a.pre); break; }
    if (base === null) { external.push(s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0]); continue; }
    const hit = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"].map((x) => base + x).find((x) => fileSet.has(x));
    if (hit) local.push(hit);
  }
  return { local, external };
}
// Java/Kotlin: package + class name index; explicit imports, wildcard imports, and same-package references.
// Apex has no package or import lines: its package is the SFDX root, names are case-insensitive, and triggers
// are left out of the index (nothing refers to a trigger by name).
const jvmPkgOf = (f, text) => (isApex(f) ? "apex:" + sfdxRootOf(f) : (text.match(/^\s*package\s+([\w.]+)/m) || [])[1] || "");
const jvm = new Map(), byPkg = new Map();
for (const f of files) if (langOf(f) === "jvm") {
  if (f.endsWith(".trigger")) continue;
  const pkg = jvmPkgOf(f, src.get(f));
  let cls = path.basename(f).replace(/\.(java|kt|cls)$/, "");
  if (isApex(f)) cls = cls.toLowerCase();
  else jvm.set(pkg ? `${pkg}.${cls}` : cls, f);
  (byPkg.get(pkg) || byPkg.set(pkg, []).get(pkg)).push({ f, cls });
}
function jvmImports(f, text) {
  const local = new Set(), external = [];
  const pkg = jvmPkgOf(f, text);
  const scan = new Set([pkg]);
  for (const m of text.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;?\s*$/gm)) {
    if (m[2]) { if (byPkg.has(m[1])) scan.add(m[1]); else external.push(m[1]); continue; }
    let parts = m[1].split("."), hit = null;
    while (parts.length && !(hit = jvm.get(parts.join(".")))) parts = parts.slice(0, -1);
    if (hit) local.add(hit); else external.push(m[1]);
  }
  // one set of words per file (\w+ splits exactly where \b would), not a regex per class: Apex namespaces get big
  const code = isApex(f) ? text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'/g, " ").toLowerCase() : text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  const words = new Set(code.match(/\w+/g));
  for (const p of scan) for (const { f: g, cls } of byPkg.get(p) || []) if (g !== f && words.has(cls)) local.add(g);
  return { local: [...local], external };
}
// Python: module index from file paths (with or without a leading src/), absolute and relative imports.
const pyMods = new Map();
for (const f of files) if (langOf(f) === "py") {
  const mod = f.replace(/\.py$/, "").replace(/\/__init__$/, "").split("/").join(".");
  pyMods.set(mod, f);
  const m = mod.match(/^(?:src|lib|app)\.(.+)$/); if (m && !pyMods.has(m[1])) pyMods.set(m[1], f);
}
function pyImports(f, text) {
  const local = new Set(), external = [];
  const here_ = f.replace(/\.py$/, "").split("/").slice(0, -1);
  const find = (mod) => { let parts = mod.split("."); while (parts.length) { const hit = pyMods.get(parts.join(".")); if (hit) return hit; parts = parts.slice(0, -1); } return null; };
  const abs = (dots, mod) => (dots ? [...here_.slice(0, here_.length - (dots - 1)), ...(mod ? mod.split(".") : [])].join(".") : mod);
  for (const m of text.matchAll(/^\s*from\s+(\.*)([\w.]*)\s+import\s+\(?([\w\s,*]+)\)?/gm)) {
    const base = abs(m[1].length, m[2]);
    let any = false;
    for (const name of m[3].split(",").map((x) => x.trim().split(/\s+/)[0]).filter((x) => x && x !== "*")) { const hit = pyMods.get(base ? `${base}.${name}` : name); if (hit) { local.add(hit); any = true; } }
    if (!any) { const hit = find(base); if (hit) local.add(hit); else if (!m[1]) external.push(m[2].split(".")[0]); }
  }
  for (const m of text.matchAll(/^\s*import\s+([\w., ]+)$/gm)) for (const mod of m[1].split(",").map((x) => x.trim().split(/\s+/)[0])) {
    const hit = find(mod); if (hit) local.add(hit); else external.push(mod.split(".")[0]);
  }
  return { local: [...local].filter((x) => x !== f), external };
}
const importsOf = { js: jsImports, jvm: jvmImports, py: pyImports };

// 3b. Tables: read from Drizzle (pgTable/mysqlTable/sqliteTable), JPA @Entity classes, SQL CREATE TABLE and Prisma models.
// Each table: { name, columns: [{ n, t, k: "pk"|"fk"|"" }], refs: [table], file, sym (the code name that points at it) }.
const snake = (x) => x.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
function topLevel(body) { // split "a: x(), b: y({..})" at depth-0 commas, ignoring strings and comments
  const parts = []; let d = 0, cur = "", q = null;
  for (let i = 0; i < body.length; i++) {
    const c = body[i], n2 = body.slice(i, i + 2);
    if (q) { cur += c; if (c === "\\") { cur += body[++i] || ""; } else if (c === q) q = null; continue; }
    if (n2 === "//") { const e = body.indexOf("\n", i); i = e < 0 ? body.length : e; continue; }
    if (n2 === "/*") { const e = body.indexOf("*/", i + 2); i = e < 0 ? body.length : e + 1; continue; }
    if (c === '"' || c === "'" || c === "`") q = c;
    if ("({[".includes(c)) d++; if (")}]".includes(c)) d--;
    if (c === "," && d === 0) { parts.push(cur); cur = ""; } else cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((x) => x.trim()).filter(Boolean);
}
function block(text, open) { // the text between the bracket at `open` and its match
  let d = 0;
  for (let i = open; i < text.length; i++) { if ("({[".includes(text[i])) d++; if (")}]".includes(text[i]) && --d === 0) return text.slice(open + 1, i); }
  return "";
}
const tables = new Map();
const addTable = (t) => { if (!tables.has(t.name)) tables.set(t.name, t); else { const o = tables.get(t.name); for (const c of t.columns) if (!o.columns.some((x) => x.n === c.n)) o.columns.push(c); o.refs.push(...t.refs); } };
for (const f of files) {
  const text = src.get(f);
  if (langOf(f) === "js") for (const m of text.matchAll(/export\s+const\s+(\w+)\s*=\s*(?:pg|mysql|sqlite)Table\(\s*["'`](\w+)["'`]\s*,\s*\{/g)) {
    const cols = [], refs = [];
    for (const part of topLevel(block(text, m.index + m[0].length - 1))) {
      const c = part.match(/^(\w+)\s*:\s*(\w+)\s*\(\s*(?:["'`](\w+)["'`])?/); if (!c) continue;
      const r = part.match(/references\(\s*\(\)\s*(?::\s*\w+\s*)?=>\s*(\w+)\./);
      if (r) refs.push(r[1]);
      cols.push({ n: c[3] || snake(c[1]), t: c[2].replace(/Enum$/, " enum"), k: /primaryKey\(/.test(part) ? "pk" : r ? "fk" : "" });
    }
    addTable({ name: m[2], columns: cols, refs, file: f, sym: m[1], symRefs: true });
  }
  if (langOf(f) === "jvm" && /@Entity\b/.test(text)) {
    const cls = (text.match(/@Entity[\s\S]*?\bclass\s+(\w+)/) || [])[1]; if (!cls) continue;
    const name = (text.match(/@Table\s*\(\s*name\s*=\s*"(\w+)"/) || [])[1] || snake(cls);
    const cols = [], refs = []; let ann = [];
    const bodyStart = text.indexOf("{", text.indexOf("class " + cls));
    let depth = 0;
    for (const line of text.slice(bodyStart + 1).split("\n")) {
      const t = line.trim();
      if (depth === 0 && t.startsWith("@")) { ann.push(t); }
      else if (depth === 0) {
        const fm = t.match(/^(?:private|protected|public)\s+(?!static|final)([\w<>,.? ]+?)\s+(\w+)\s*(?:=[^;]*)?;/);
        if (fm && !ann.some((a) => /@Transient|@OneToMany|@ManyToMany/.test(a))) {
          const rel = ann.some((a) => /@(ManyToOne|OneToOne)/.test(a));
          const cn = (ann.join(" ").match(/@(?:Join)?Column\s*\([^)]*name\s*=\s*"(\w+)"/) || [])[1] || (rel ? snake(fm[2]) + "_id" : snake(fm[2]));
          if (rel) refs.push(fm[1]);
          cols.push({ n: cn, t: rel ? "→ " + fm[1] : fm[1], k: ann.some((a) => /@Id\b/.test(a)) ? "pk" : rel ? "fk" : "" });
        }
        if (t && !t.startsWith("@") && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*")) ann = [];
      }
      for (const c of line.replace(/"[^"]*"/g, "")) { if (c === "{") depth++; if (c === "}") depth--; }
      if (depth < 0) break;
    }
    addTable({ name, columns: cols, refs, file: f, sym: cls, entity: true });
  }
}
// SQL migrations and Prisma schemas live outside the code files, so walk for them separately.
const schemaFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.name.startsWith(".") || SKIP.includes(e.name) || exclude.some((r) => r.test(rel) || r.test(rel + "/"))) continue;
    if (e.isDirectory()) walk(rel); else if (/\.(sql|prisma)$/.test(e.name)) schemaFiles.push(rel);
  }
})("");
for (const f of schemaFiles.sort()) {
  const text = fs.readFileSync(path.join(repo, f), "utf8");
  if (f.endsWith(".sql")) for (const m of text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:["`]?\w+["`]?\.)?["`]?(\w+)["`]?\s*\(/gi)) {
    const cols = [], refs = [];
    for (const part of topLevel(block(text, m.index + m[0].length - 1))) {
      const r = part.match(/references\s+(?:["`]?\w+["`]?\.)?["`]?(\w+)/i); if (r) refs.push(r[1]);
      if (/^(constraint|primary\s+key|foreign\s+key|unique|check|exclude)\b/i.test(part)) continue;
      const c = part.match(/^["`]?(\w+)["`]?\s+([\w]+(?:\s*\([^)]*\))?)/); if (!c) continue;
      cols.push({ n: c[1], t: c[2].toLowerCase(), k: /primary\s+key/i.test(part) ? "pk" : r ? "fk" : "" });
    }
    addTable({ name: m[1], columns: cols, refs, file: f, sql: true });
  }
  if (f.endsWith(".prisma")) for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const cols = [], refs = [];
    for (const line of m[2].split("\n")) {
      const c = line.trim().match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/); if (!c || c[1].startsWith("@@")) continue;
      if (/@relation/.test(c[5])) { refs.push(c[2]); continue; }
      if (c[3]) continue;
      cols.push({ n: (c[5].match(/@map\("(\w+)"\)/) || [])[1] || c[1], t: c[2], k: /@id\b/.test(c[5]) ? "pk" : "" });
    }
    addTable({ name: (m[2].match(/@@map\("(\w+)"\)/) || [])[1] || m[1], columns: cols, refs, file: f, sym: m[1] });
  }
}
// refs can name a table, a Drizzle variable or a JPA/Prisma class: normalise to table names
const bySym = new Map([...tables.values()].filter((t) => t.sym).map((t) => [t.sym, t.name]));
for (const t of tables.values()) t.refs = [...new Set(t.refs.map((r) => (tables.has(r) ? r : bySym.get(r))).filter((r) => r && r !== t.name))];

// 4. A file's own summary: its opening comment or docstring, first sentence.
function summaryOf(f, text) {
  let body = text.replace(/^\s*(["']use (client|server)["'];?\s*)/, "");
  if (langOf(f) === "js") body = body.replace(/^\s*import[\s\S]*?from\s*["'][^"']+["'];?|^\s*import\s*["'][^"']+["'];?/gm, "");
  else body = body.replace(/^\s*(package|import|from)\s[^\n]*$/gm, "").replace(/^#![^\n]*$/m, "");
  body = body.replace(/^\s*(@\w+(\([^)]*\))?\s*)+(?=\/\*)/, "").trimStart();
  let s = "";
  const m = body.match(/^(?:\/\*\*?([\s\S]*?)\*\/|((?:\/\/[^\n]*\n?)+)|"""([\s\S]*?)"""|'''([\s\S]*?)'''|((?:#[^\n]*\n?)+))/);
  if (m) s = (m[1] || m[2] || m[3] || m[4] || m[5]).split("\n").map((l) => l.trim().replace(/^(\/\/+|\*|#+)\s?/, "")).filter((l) => !l.startsWith("@")).join(" ").replace(/\s+/g, " ").trim();
  if (/^(copyright|license|spdx)/i.test(s)) s = "";
  const dot = s.search(/[.!?](\s|$)/);
  if (dot > 15) s = s.slice(0, dot + 1);
  if (s.length > 120) s = s.slice(0, 117).replace(/\s\S*$/, "") + "…";
  if (!s && model.framework === "next" && f.startsWith("app/")) {
    const route = "/" + f.slice(4).replace(/(^|\/)(page|route|layout)\.tsx?$/, "").replace(/\.(tsx?|mts)$/, "");
    if (/page\.tsx$/.test(f)) s = `Page at ${route}`; else if (/route\.tsx?$/.test(f)) s = `Route ${route}`;
  }
  return s;
}

// 5. Edges: file -> file, file -> outside service, plus the model's own links.
const externals = [...nodes.values()].filter((n) => n.detect);
const fileEdges = new Map();
const addEdge = (s, t, label, w = 1) => {
  if (!s || !t || s === t) return;
  const k = s + "|" + t, e = fileEdges.get(k) || fileEdges.set(k, { s, t, w: 0, labels: new Set() }).get(k);
  e.w += w; if (label) e.labels.add(label);
};
const fid = (f) => "f:" + f;
const labelFor = (from, to) => { for (const r of model.labels || []) if (globRe(r.from).test(from) && globRe(r.to).test(to) && (!r.contains || src.get(from).includes(r.contains))) return r.label; return null; };
const usedExternal = new Set();
for (const f of files) {
  if (!owner.has(f)) continue;
  const text = src.get(f), { local, external } = importsOf[langOf(f)](f, text);
  for (const r of local) if (owner.has(r)) addEdge(fid(f), fid(r), labelFor(f, r));
  for (const x of externals) {
    const d = x.detect;
    const byPkg_ = (d.packages || []).some((p) => external.some((k) => globRe(p).test(k)));
    const byHost = d.hosts && new RegExp(`https?://[^\\s"'\`]*(${d.hosts})`).test(text);
    const byText = d.text && new RegExp(d.text).test(text);
    if (byPkg_ || byHost || byText) { addEdge(fid(f), x.id, d.label || "HTTPS"); usedExternal.add(x.id); }
  }
  if (model.framework === "next" && f.startsWith("app/") && !f.startsWith("app/api/"))
    for (const m of text.matchAll(/['"`]\/api\/([a-z0-9-]+)/g)) {
      const target = files.find((g) => g.startsWith(`app/api/${m[1]}/`) && /route\.tsx?$/.test(g));
      if (target) addEdge(fid(f), fid(target), "HTTP");
    }
}
// Code -> table: Drizzle tables imported by name, Supabase .from("t"), JPA repositories and entities.
const tid = (name) => "t:" + name;
const drizzleFiles = new Set([...tables.values()].filter((t) => t.symRefs).map((t) => t.file));
const repoOf = new Map([...tables.values()].filter((t) => t.entity).map((t) => [t.sym + "Repository", t.name]));
for (const f of files) {
  if (!owner.has(f) || !tables.size) continue;
  const text = src.get(f);
  if (langOf(f) === "js") {
    for (const m of text.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const hit = jsImports(f, `import x from "${m[2]}"`).local[0];
      if (!hit || !drizzleFiles.has(hit)) continue;
      for (const nm of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, ""))) if (bySym.has(nm) && tables.get(bySym.get(nm)).file === hit) addEdge(fid(f), tid(bySym.get(nm)), "SQL");
    }
    for (const m of text.matchAll(/\.from\(\s*["'](\w+)["']\s*\)/g)) if (tables.has(m[1])) addEdge(fid(f), tid(m[1]), "SQL");
  }
  if (langOf(f) === "jvm") {
    for (const t of tables.values()) if (t.entity && t.file === f) addEdge(fid(f), tid(t.name), "maps");
    for (const [r, name] of repoOf) if (new RegExp(`\\b${r}\\b`).test(text) && tables.get(name).file !== f) addEdge(fid(f), tid(name), "JPA");
  }
}
const refOf = (r) => (nodes.has(r) ? r : fileSet.has(r) ? fid(r) : null);
const warnings = [];
for (const l of model.links || []) {
  const s = refOf(l.from), tos = l.to.includes("*") ? files.filter((f) => globRe(l.to).test(f)).map(fid) : [refOf(l.to)];
  if (!s) warnings.push(`link from unknown "${l.from}"`);
  for (const t of tos) if (t) addEdge(s, t, l.label, l.weight || 10); else warnings.push(`link to unknown "${l.to}"`);
  if (nodes.has(l.from)) usedExternal.add(l.from); if (nodes.has(l.to)) usedExternal.add(l.to);
}

// Notes: one-liners the model supplies for files without their own comment; keys match the end of the path.
const noteFor = (f) => { for (const [k, v] of Object.entries(model.notes || {})) if (f === k || f.endsWith("/" + k)) return v; return ""; };
// 6. File nodes under their groups, named relative to the group's common folder; counts bubble up.
const byGroup = new Map();
for (const [f, g] of owner) (byGroup.get(g) || byGroup.set(g, []).get(g)).push(f);
for (const [g, list] of byGroup) {
  const dirs = list.map((f) => f.split("/").slice(0, -1));
  let common = dirs[0];
  for (const d of dirs) { let i = 0; while (i < common.length && common[i] === d[i]) i++; common = common.slice(0, i); }
  const pre = common.length ? common.join("/") + "/" : "";
  for (const f of list.sort()) {
    const text = src.get(f);
    nodes.set(fid(f), { id: fid(f), parent: g, name: f.slice(pre.length).replace(/\.\w+$/, ""), summary: noteFor(f) || summaryOf(f, text), kind: "file", path: f, lines: text.split("\n").length, depth: nodes.get(g).depth + 1 });
  }
  if (pre) nodes.get(g).paths = [pre];
}
if (tables.size) {
  const stores = [...nodes.values()].filter((n) => n.kind === "datastore");
  const store = stores.find((n) => model.tables === n.id) || stores.find((n) => (findModel(n.id) || {}).tables) || stores[0];
  if (!store) warnings.push(`${tables.size} tables found but the model has no datastore to put them in`);
  else {
    const own = [...nodes.values()].filter((n) => n.parent === store.id && n.kind === "file");
    if (own.length) {
      const cid = store.id + "-code";
      nodes.set(cid, { id: cid, parent: store.id, name: "Schema code", summary: "Table definitions and the database client", kind: "group", depth: store.depth + 1, paths: store.paths });
      for (const n of own) { n.parent = cid; n.depth++; }
    }
    for (const t of tables.values()) {
      nodes.set(tid(t.name), { id: tid(t.name), parent: store.id, name: t.name, summary: "", kind: "table", columns: t.columns, path: t.file, depth: store.depth + 1 });
      for (const r of t.refs) addEdge(tid(t.name), tid(r), "", 2);
    }
    store.tables = tables.size;
  }
}
// a file that reaches named tables doesn't also need an arrow to the schema file that declares them
const toTables = new Set([...fileEdges.values()].filter((e) => e.t.startsWith("t:")).map((e) => e.s));
for (const e of [...fileEdges.values()]) if ((!nodes.has(e.s) || !nodes.has(e.t)) || (toTables.has(e.s) && drizzleFiles.has(e.t.slice(2)))) fileEdges.delete(e.s + "|" + e.t);
const kids = new Map();
for (const n of nodes.values()) if (n.parent) (kids.get(n.parent) || kids.set(n.parent, []).get(n.parent)).push(n.id);
(function tally(id) {
  const n = nodes.get(id);
  if (n.kind === "file") { n.files = 1; return; }
  if (n.kind === "table") { n.files = 0; n.lines = 0; return; }
  n.files = 0; n.lines = 0;
  for (const c of kids.get(id) || []) { tally(c); const k = nodes.get(c); n.files += k.files || 0; n.lines += k.lines || 0; }
})(model.root.id);
for (const n of nodes.values()) delete n.detect;
for (const r of leafRules) if (!byGroup.has(r.id)) warnings.push(`group "${r.id}" owns no files`);
for (const x of externals) if (!usedExternal.has(x.id)) warnings.push(`outside service "${x.id}" is never used`);

// 6b. History: the last N commits (first parent), each change placed on the map, arrows that appeared or went away,
// and the diffs in a side file the page loads only when asked. Off with --no-history; --commits N, --since DATE.
const argVal = (k) => { const i = args.indexOf(k); return i > -1 ? args[i + 1] : null; };
const git = (a, input) => { const r = spawnSync("git", ["-C", repo, ...a], { input, maxBuffer: 1 << 30 }); return r.status === 0 ? r.stdout : null; };
let history = null;
const diffs = {};
if (!args.includes("--no-history") && git(["rev-parse", "--git-dir"])) {
  const n = +(argVal("--commits") || 100), since = argVal("--since");
  const log = git(["log", "--first-parent", "--diff-merges=first-parent", "-M", `-n${n}`, ...(since ? [`--since=${since}`] : []), "--format=%x1e%H%x1f%h%x1f%an%x1f%aI%x1f%s", "--numstat", "--summary"]).toString();
  const placeOf = (p) => (owner.has(p) ? fid(p) : (leafRules.find((r) => r.res.some((re) => re.test(p))) || {}).id || null);
  // Fill c.files from `--numstat --summary` lines; changes outside the map only count.
  const readChanges = (c, rest) => {
    const created = new Set(), deleted = new Set();
    for (const line of rest) {
      const m = line.match(/^ (create|delete) mode \d+ (.+)$/); if (m) (m[1] === "create" ? created : deleted).add(m[2]);
    }
    for (const line of rest) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/); if (!m) continue;
      let p = m[3], from = null;
      const br = p.match(/^(.*)\{(.*) => (.*)\}(.*)$/), plain = p.match(/^(.+) => (.+)$/);
      if (br) { from = (br[1] + br[2] + br[4]).replace(/\/\//g, "/"); p = (br[1] + br[3] + br[4]).replace(/\/\//g, "/"); }
      else if (plain) { from = plain[1]; p = plain[2]; }
      const node = placeOf(p) || (from && placeOf(from));
      if (!node) { c.out++; continue; }
      c.files.push({ p, n: node, add: +m[1] || 0, del: +m[2] || 0, st: created.has(p) ? "A" : deleted.has(p) ? "D" : from ? "R" : "M", ...(from ? { from } : {}) });
    }
  };
  const commits = [];
  for (const rec of log.split("\x1e").slice(1)) {
    const [head, ...rest] = rec.split("\n");
    const [h, sh, a, d, subj] = head.split("\x1f");
    const c = { h, sh, a, d, s: subj, files: [], out: 0, edges: { add: [], del: [] } };
    Object.defineProperties(c, { base: { value: h + "^" }, head: { value: h } });
    readChanges(c, rest);
    commits.push(c);
  }
  commits.reverse(); // oldest first, left to right
  // Claude turns, recorded by the plugin's hook: each is a pair of working-tree snapshots kept under refs/atlas/turns/.
  // The log lives inside .git (never committed), since it holds what the person asked.
  const turns = [];
  const turnLog = path.resolve(repo, git(["rev-parse", "--git-path", "atlas/turns.jsonl"])?.toString().trim() || ".git/atlas/turns.jsonl");
  if (fs.existsSync(turnLog)) {
    const sinceT = since ? Date.parse(since) : 0;
    const recs = fs.readFileSync(turnLog, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && r.a && r.b && Date.parse(r.t) >= sinceT).slice(-(+(argVal("--turns") || 200)));
    for (const r of recs) {
      const ra = `refs/atlas/turns/${r.id}/a`, rb = `refs/atlas/turns/${r.id}/b`;
      const out_ = git(["diff", "--numstat", "--summary", "-M", ra, rb]); if (out_ == null) continue;
      const c = { h: "t-" + r.id, sh: r.id.slice(-6), a: "Claude", d: r.t, s: r.prompt || "(no prompt)", sess: r.session, ra, rb, files: [], out: 0, edges: { add: [], del: [] } };
      Object.defineProperties(c, { base: { value: ra }, head: { value: rb }, turn: { value: true } });
      readChanges(c, out_.toString().split("\n"));
      if (c.files.length || c.out) turns.push(c);
    }
  }
  const all = [...commits, ...turns];
  // arrows before/after, for changed code files only, read in one batch through git cat-file
  const want = [];
  for (const c of all) for (const f of c.files) if (langOf(f.p)) { want.push(`${c.head}:${f.p}`, `${c.base}:${f.from || f.p}`); }
  const blobs = new Map();
  if (want.length) {
    const buf = git(["cat-file", "--batch"], want.join("\n") + "\n");
    let i = 0, k = 0;
    while (buf && i < buf.length && k < want.length) {
      const nl = buf.indexOf(10, i), hdr = buf.slice(i, nl).toString();
      if (/ missing$/.test(hdr)) { i = nl + 1; k++; continue; }
      const size = +hdr.split(" ")[2];
      blobs.set(want[k], buf.slice(nl + 1, nl + 1 + size).toString()); i = nl + 1 + size + 1; k++;
    }
  }
  const nodeOfPath = (p) => placeOf(p);
  for (const c of all) for (const f of c.files) {
    if (!langOf(f.p)) continue;
    const imp = (t, p) => (t == null ? new Set() : new Set(importsOf[langOf(p)](p, t).local.map(nodeOfPath).filter(Boolean)));
    const after = imp(blobs.get(`${c.head}:${f.p}`), f.p), before = imp(blobs.get(`${c.base}:${f.from || f.p}`), f.from || f.p);
    const me = f.n;
    for (const t of after) if (!before.has(t) && t !== me) c.edges.add.push([me, t]);
    for (const t of before) if (!after.has(t) && t !== me) c.edges.del.push([me, t]);
  }
  // diffs, one git show per commit, capped per file and overall; kept out of the page
  let total = 0; const CAP_FILE = 30000, CAP_ALL = +(argVal("--diff-cap") || 3e6);
  if (!args.includes("--no-diffs")) for (const c of [...turns].reverse().concat([...commits].reverse())) {
    if (total > CAP_ALL || !c.files.length) continue;
    const out_ = git(c.turn ? ["diff", "--no-color", "-U3", "-M", c.base, c.head] : ["show", "--format=", "--no-color", "-U3", "-M", "--diff-merges=first-parent", c.h]); if (!out_) continue;
    const onMap = new Set(c.files.map((f) => f.p)), per = {};
    for (const chunk of out_.toString().split(/^(?=diff --git )/m)) {
      const m = chunk.match(/^diff --git a\/(.+?) b\/(.+)$/m); if (!m || !onMap.has(m[2])) continue;
      const body = chunk.length > CAP_FILE ? chunk.slice(0, CAP_FILE) + "\n… (cut)" : chunk;
      per[m[2]] = body; total += body.length;
      const f = c.files.find((x) => x.p === m[2]), hl = body.match(/^@@ -\d+(?:,\d+)? \+(\d+)/m); if (f && hl) f.line = +hl[1];
    }
    diffs[c.h] = per;
  }
  history = { repoPath: repo, diffs: Object.keys(diffs).length ? "diffs.json" : null, commits, turns };
}

// 6c. Source for "Ask Claude": a side file the page loads on the first question, then sends only the code under the
// box asked about (see ASK limits in viewer.html). Limits: files over FILE_KB go as outlines only; once the total
// passes --source-kb (default 3072), the least-connected files go as outlines only. Secret-looking values are masked
// here and in diffs. Off with --no-source or "source": false in the model.
const SECRET_RES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g, /\bsk-[A-Za-z0-9_-]{20,}/g, /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g, /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@\/"'`]+:[^\s@\/"'`]+@/gi,
];
const SECRET_KV = /((?<![a-z])(?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|client[_-]?secret|auth)[\w-]*["'`]?\s*[:=]\s*)(["'`])([^"'`\s]{8,})\2/gi;
let masked = 0;
function redact(t) {
  for (const re of SECRET_RES) t = t.replace(re, () => (masked++, "[secret removed]"));
  return t.replace(SECRET_KV, (m, k, q, v) => (/^(process\.env|import\.meta|\$\{)/.test(v) ? m : (masked++, `${k}${q}[secret removed]${q}`)));
}
const DECL = {
  js: /^\s*(export\s+(default\s+)?)?(async\s+)?(function\*?|class|interface|type|enum|const|let)\s+[\w$]+|^\s*export\s+\{|^\s*(public|private|protected|static|async|get|set)?\s*[\w$]+\s*\([^)]*\)\s*[:{]/,
  jvm: /^\s*(@\w+|((public|private|protected|internal|static|final|abstract|open|data|override|suspend)\s+)*(class|interface|enum|record|object|fun|val|var|void|[A-Z][\w<>,\[\] ?]*)\s+\w+\s*[({=:<]?)/,
  py: /^\s*(async\s+)?(def|class)\s+\w+|^[A-Z_][A-Z0-9_]*\s*=/,
};
function outline(f, text) {
  const re = DECL[langOf(f)] || DECL.js;
  return text.split("\n").filter((l) => re.test(l) && l.trim().length > 2).slice(0, 40).map((l) => l.replace(/\s+$/, "").slice(0, 160)).join("\n");
}
let source = null;
if (!args.includes("--no-source") && model.source !== false) {
  const FILE_KB = 100, TOTAL = (+(argVal("--source-kb")) || 3072) * 1024;
  const deg = new Map();
  for (const e of fileEdges.values()) for (const x of [e.s, e.t]) if (x.startsWith("f:")) deg.set(x.slice(2), (deg.get(x.slice(2)) || 0) + e.w);
  const placed = [...owner.keys()].sort((a, b) => (deg.get(b) || 0) - (deg.get(a) || 0) || src.get(a).length - src.get(b).length);
  let total = 0, full = 0, outl = 0;
  source = {};
  for (const f of placed) {
    const t = redact(src.get(f));
    if (t.length <= FILE_KB * 1024 && total + t.length <= TOTAL) { source[f] = { t }; total += t.length; full++; }
    else { source[f] = { o: outline(f, t) }; total += source[f].o.length; outl++; }
  }
  source = { files: source, full, outl, kb: Math.round(total / 1024) };
}

// 7. The page, and an index of file -> group for tools that map changes onto the map.
const data = {
  name: model.name, theme: model.theme, generated: new Date().toISOString().slice(0, 10),
  root: model.root.id, open: model.open || [], history, source: source ? "source.json" : null,
  nodes: [...nodes.values()],
  edges: [...fileEdges.values()].map((e) => ({ s: e.s, t: e.t, w: e.w, l: [...e.labels] })),
};
const tpl = fs.readFileSync(path.join(here, "viewer.html"), "utf8");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, tpl.replace("/*__TITLE__*/", `${model.name} atlas`).replace("/*__DATA__*/null", JSON.stringify(data).replace(/</g, "\\u003c")));
if (history?.diffs) fs.writeFileSync(path.join(path.dirname(out), "diffs.json"), JSON.stringify(diffs, (k, v) => (typeof v === "string" ? redact(v) : v)));
if (source) fs.writeFileSync(path.join(path.dirname(out), "source.json"), JSON.stringify(source.files));
else fs.rmSync(path.join(path.dirname(out), "source.json"), { force: true });
fs.writeFileSync(path.join(path.dirname(out), "index.json"), JSON.stringify(Object.fromEntries([...owner].sort()), null, 0));
const bare = [...owner.keys()].filter((f) => !nodes.get(fid(f)).summary);
const langs = {}; for (const f of files) langs[langOf(f)] = (langs[langOf(f)] || 0) + 1;
console.log(`${files.length} files (${tables.size ? tables.size + " tables, " : ""}${Object.entries(langs).map(([k, v]) => `${v} ${k}`).join(", ")}), ${owner.size} placed, ${unowned.length} unplaced, ${data.edges.length} edges -> ${out}`);
if (unowned.length) console.log("unplaced:\n  " + unowned.join("\n  "));
if (bare.length) console.log(`no summary (add to "notes"): ${bare.length}\n  ` + bare.join("\n  "));
if (warnings.length) console.log("warnings:\n  " + warnings.join("\n  "));
if (history) { const ch = history.commits; console.log(`history: ${ch.length} commits${ch.length ? ` (${ch[0].d.slice(0, 10)} → ${ch[ch.length - 1].d.slice(0, 10)})` : ""}, ${ch.reduce((a, c) => a + c.files.length, 0)} file changes on the map, ${ch.reduce((a, c) => a + c.edges.add.length + c.edges.del.length, 0)} arrow changes, ${history.turns.length} Claude turns, diffs ${history.diffs ? Math.round(fs.statSync(path.join(path.dirname(out), "diffs.json")).size / 1024) + " KB" : "off"}`); }
console.log(source ? `source for Ask: ${source.full} files in full, ${source.outl} as outlines, ${source.kb} KB${masked ? `, ${masked} secret-looking values masked` : ""}` : "source for Ask: off");
if (args.includes("--summary")) {
  // connections between groups (files rolled up), strongest first: the check that the grouping tells a true story
  const g = (id) => { let n = nodes.get(id); while (n.kind === "file") n = nodes.get(n.parent); return n.id; };
  const agg = new Map();
  for (const e of fileEdges.values()) { const a = g(e.s), b = g(e.t); if (a !== b) agg.set(a + " -> " + b, (agg.get(a + " -> " + b) || 0) + e.w); }
  console.log("connections:\n  " + [...agg].sort((x, y) => y[1] - x[1]).slice(0, 40).map(([k, w]) => `${k}  ${w}`).join("\n  "));
}
