---
name: vrd
description: "Draw a VRD (Visual Requirements Doc), a one-page, pictures-first replacement for a PRD. It shows real screen mockups for every platform in story order, in the app's own look. Anyone can play the flow as each person, like a game, and see the features the app already has that the new one overlaps with. It sketches the idea, so it has no tickets and no build status: once the team agrees, its list of changes splits easily into tickets. Use when asked for a VRD, a storyboard, a visual spec or a visual PRD; to plan, review or explain a feature with pictures; or to update an existing VRD."
license: MIT
metadata:
  version: "0.8.0"
---

# VRD: Visual Requirements Doc

Show, Don't Spec. A VRD is one self-contained HTML page per feature. Anyone should get it in 3 minutes:

- a hero: one line with the product, version, author and date, then a headline, a **TL;DR** and a small flow diagram. The TL;DR has 4 short lines: why, what, in scope, not now;
- **Play the flow as**: pick a person, like a player in a game, and play their journey. A player shows one screen at a time, with a short note beside it, and steps on by itself. At the end, a "journey done" card offers the next person. With one kind of person, it is one **Watch the flow** button;
- **the storyboard**: real screens in story order, with a tab per platform. A click opens a screen large, with what changes on it and notes;
- **overlaps**: the features the app has today that this one touches, each with the plan or an open question;
- **All changes**: every change from the screens, per platform, behind a button in the hero, so the page stays short;
- decision tiles and open questions that fold.

The template is [templates/VRD.html](templates/VRD.html). Its four script blocks:

| Block | Holds | Changes |
| --- | --- | --- |
| `THEME` | the app's look | once per project |
| `KIT` | frames, app helpers, the data check | never |
| `FEATURE` | the feature's data and mocks | per feature |
| `RENDER` | the code that draws the page | never |

The worked example in FEATURE is made up. Replace it.

[scripts/vrd.mjs](scripts/vrd.mjs) keeps every VRD on the same page, in every project. It needs Node 18 or newer. `<skill>` is the folder of this SKILL.md.

| Command | Does |
| --- | --- |
| `node <skill>/scripts/vrd.mjs new docs/vrd/<slug>.html --theme docs/vrd/theme.js` | copies the template to a new page, with the project's THEME |
| `node <skill>/scripts/vrd.mjs sync docs/vrd/*.html --theme docs/vrd/theme.js` | rebuilds pages on the current template; keeps each page's FEATURE and `<title>`. Skip it while the project has no pages. |
| `node <skill>/scripts/vrd.mjs check docs/vrd/*.html --theme docs/vrd/theme.js` | runs the page's data check and every mock in Node; fails if the frame or THEME drifted |

## Rules

- **Pictures first.** Any text over one short line goes into the pop-up (`see`, `behind`, `facts`) or a fold. Captions, TL;DR lines, tiles and change lines stay short.
- **Read the code for every screen the feature touches, on every platform**: web, iOS, Android, and any other client. Not only the one you know best. Draw each screen as it will look after the change, on today's real layout. The change lines say what is new; `anno()` marks it on the screen where that helps.
- **The idea, not the tickets.** A VRD sketches the idea, so the team agrees on it. It has no tickets and no build status (built, to build): a change is one line of what changes on that screen. Once the team agrees, All changes splits easily into tickets: ask the agent to file them in the tracker.
- **Find the overlaps.** While you read the code, look for features the app already has that this one touches: the same screen, the same data (a cart, an order, a profile), the same button or entry point, the same notifications, the same word for something else. List each in `overlaps`, with the plan or an open question. Each one must point to code you read; never make one up.
- **Name the roles.** When more than one kind of person acts in the flow (a host and a guest, a buyer and a seller, an admin and a member), list them in `roles` and give every view its `role`. Each role's views become that person's journey, and the hero gets a "Play the flow as" button for each.
- **One VRD per feature.** Update it. Never make a second document for the same feature. Each update adds 1 to `version` and sets `date` to today.
- **Same page in every project.** Change only THEME, FEATURE and the `<title>` and description in `<head>`. Never edit the CSS, KIT or RENDER of a page: change the template in the skill, then run `sync`.
- **Text fields are HTML.** `<i>` and `<code>` work. Wrap text copied from code in `esc()`, so `<DishRow>` shows and does not vanish: `` `Reuse ${esc("<DishRow>")} on the cart` ``. Role names, people and avatars are escaped for you.
- Only the screens wear the app's look. The page around them stays neutral.
- Mock data is made up. No real customer names or emails.

## Step 1: the app's look (once per project, again when it changes)

If the project already has `docs/vrd/theme.js`, run `new` or `check` with `--theme`. It warns when a design file named in THEME's `source` changed after theme.js. No warning: use theme.js and go to step 2. A warning, or no theme.js: read the design system and write that file.

1. Find the design tokens: colors, fonts, corner radius, spacing. Search the whole repo: in a monorepo they often sit in a shared package (`packages/ui`, `packages/tokens`), not in the app. Look in:
   - Web: CSS custom properties (`:root`; dark mode in `.dark`, `[data-theme="dark"]` or `@media (prefers-color-scheme: dark)`), Tailwind v4 `@theme` blocks, `tailwind.config.*`, shadcn `components.json` and the `globals.css` it names, SCSS or Less variables.
   - Theme objects in code: MUI `createTheme`, Chakra `extendTheme` or `createSystem`, Mantine `createTheme`, the styled-components or Emotion `ThemeProvider` theme, Vanilla Extract, Panda or Stitches tokens.
   - iOS: `*.xcassets/**/*.colorset/Contents.json` (light and dark), SwiftUI `Color`, `Font` and theme files.
   - Android: `res/values/colors.xml`, `res/values-night/`, `themes.xml`, Compose `Color.kt`, `Theme.kt`, `Type.kt`.
   - Flutter: `ThemeData`, `ColorScheme` and `TextTheme`. React Native: the theme or colors file, React Navigation themes, NativeWind's Tailwind config.
   - Design-token files: `tokens.json`, `*.tokens.json`, Style Dictionary or Figma design-token exports.

   If users can pick an accent color or a brand, use the default one.
2. Write every color as one value CSS reads on its own: `#RRGGBB`, or the app's own `rgb()`, `hsl()` or `oklch()`. `check` fails on anything else, because the screen would paint nothing.
   - Follow a `var()` to its end. `--color-primary: var(--primary)` and `--primary: var(--orange-600)` mean the value of `--orange-600`.
   - shadcn on Tailwind v3 stores `--primary: 222 47% 11%` and paints it with `hsl(var(--primary))`. Write `hsl(222 47% 11%)`.
   - Android writes `#AARRGGBB`: drop the first 2 digits. `#FF2F7D4F` is `#2F7D4F`. CSS reads 8 digits as `#RRGGBBAA`, so a copied value turns into another color.
   - An iOS color set gives each channel as `0x2F`, as 0–255, or as 0–1. Multiply 0–1 values by 255.
3. Fill THEME. Copy the block from the template and set:

   | Key | Take it from |
   | --- | --- |
   | `color.light`, `color.dark` | `bg` page background · `card` card fill · `surface` muted fill (grouped lists, chips) · `text` · `muted` secondary text · `line` borders · `primary` brand or accent · `onPrimary` text on primary · `ok`, `warn`, `bad` status colors |
   | `font` | `family` the font stack · `url` a stylesheet link for a web font (the page then loads it from the web; leave it empty to stay offline) · `heading` the heading weight |
   | `radius` | `control` inputs · `button` buttons · `card` cards, in px |
   | `space` | the base spacing unit, in px (Tailwind: 4) |
   | `app` | `name`, and `mark`: 1 or 2 letters for the app icon |
   | `nav` | the real items: `web` sidebar, `ios` tab bar, `android` bottom bar |
   | `web`, `ios`, `android` | only what differs on that platform, like `{radius:{button:999}}` |
   | `source` | the design files the values came from, as paths from the project root, separated by commas. Not shown on the page. It tells the next agent where to look, and `--theme` warns when one of them changes after theme.js. |

   The app has no dark mode: leave `dark` out, and the screens stay light. A key has no value: leave it out, and KIT uses the neutral look.
4. Copy the look of the app's own components. Read its real button, card, list row, input, nav bar and tab bar. Put their shape (height, padding, weight, border, shadow, letter case) into `THEME.css`, scoped to `.ours` so other companies' pages stay neutral: `.ours .a-btn{min-height:44px;font-weight:700}`. Change markup only where CSS cannot: `THEME.ui.btn=(t,kind,o)=>…` replaces that helper. A replaced `btn` must keep `o.wide`. Plain HTML and CSS, no framework.
5. No design system at all: keep the template's neutral values. Set only `app`, `nav` and `source`.
6. Save the block as `docs/vrd/theme.js` (or next to the project's other specs). It must be plain script, `const THEME={…};`, not a module. Every VRD of the project carries this same block, so they all look alike. After theme.js changes, run `sync` with `--theme`.



## Step 2: read the feature

- The brief, spec, decisions and open questions, where they exist.
- The code of every screen the feature touches, per platform. Note what exists today and what changes.
- The code of the features the app has today that this one meets: the same data, screens, buttons, notifications or names. These become `overlaps`.

## Step 3: fill FEATURE

Make the page with `new` (see the table above). Replace the whole FEATURE block, with the feature-only helpers at its top. Set `<title>` and the description in `<head>`. Keep everything else as it is.

| Field | Holds |
| --- | --- |
| `title` | the feature's name: the document's title, in the browser tab |
| `product` | the product's name. The feature's name is `title`. |
| `version` | the VRD's own version: `"1"` for a new page, then 1 more on each update. The page shows `v1`. |
| `author` | who asked for the VRD: their name from `git config user.name`, or ask |
| `date` | the day of this version, like "11 Dec 2026" |
| `headline` | one sentence: what the user gets |
| `tldr` | `{why, what, scope, out}`, one short line each: the problem, what we build, what is in scope, what is not now. |
| `diagram` | `alt`: one sentence that says what the picture shows. `nodes:[{av,label,value,note,k}]`, left to right; `k`: `person`, `other`, `app`; `ext:true` for another company. Optional `branch:{from,…}` hangs below node `from`. |
| `platforms` | `[{id,name,external}]`. Tabs follow this order. `external:true` is another company's page: it gets no tab. |
| `roles` | `[{id, name, who, av}]`: the kinds of people who act, like `{id:"guest", name:"Guests", who:"Leo, Priya", av:"LE"}`. `av` is the avatar: 2 letters or one emoji; it defaults to the first 2 letters of `who`. Two or more give the page "Play the flow as" buttons. An `id` must not be a platform id, `all` or `changes`. Leave `roles` out when one kind of person does everything. |
| `chapters` | `[{name}]`, the story's chapters |
| `steps` | see below, in chapter order |
| `overlaps` | `[{feature, steps, what, plan}]`, or `ask` and `who` in place of `plan` for an open question. `feature`: the existing feature · `what`: one line on where they meet · `steps`: the step numbers where it shows, counted from 1 |
| `decisions` | `[[topic, decision, why]]`; the why shows on hover |
| `later` | ideas for after this version; All changes lists them under Later |
| `questions` | `[[question, where it stands, who]]` |

A step: `{ch, title, main, see, behind:[…], facts:[[label,value]], factsNote, q, qWho, v:{<platform>:{who, role, chg:["what changes", …], mock:()=>html}}}`. `main` is the platform the Whole flow tab shows. `role` is a role id; when you play as that role, the player shows its view of the step. `see` is one or two sentences, `behind` folds under "How it works", `q` is an open question shown on the screen.

`chg` lists what changes on that screen, one short line each. `chg:[]` means the screen stays as today.

KIT gives FEATURE these globals. Never declare these names again in FEATURE: `VRD`, `LOOK`, `esc`, and every frame and helper below.

- Frames: `web(where, html, {nav})` a desktop window (`nav`: the active sidebar item), `web(url, html, {phone:true})` a phone browser, `ios(html, {tab})`, `android(html, {tab})`, `ext(where, html, {phone})` another company's page. Leave out `nav` or `tab` and the frame has no sidebar or tab bar. `items:[…]` replaces THEME's nav items for one screen, for a second web app or an admin area.
- App parts: `nav(title, back)`, `btn(text, kind, {wide})` with kind `primary`, `secondary`, `ghost` or `danger`, `hot(text, kind, {wide})` the next tap (drawn with a ring), `btns(…)`, `card(html)`, `list(rows, head)`, `row(left, right, {lead, sub})`, `field(label, value)`, `badge(text, tone)` with tone `ok`, `warn`, `bad` or `primary`, `push(title, text)`, `toast(text)`, `seg(items, on)`, `photo(emoji, caption)`, `avatar(text)`, `check(on)`, `bubble(text, mine)`, `dialog(title, text, …buttons)`, `heading`, `text`, `note`.
- Reviewer's note on a screen: `anno(head, text)`.
- `esc(text)`: makes copied text safe to show.

One `hot` per screen. Each step in the Whole flow should continue from the last tap.

## Step 4: check

1. Run `check` (see the table above). It must print OK for every page. It runs the same data check as the page, and every mock, so it needs no browser.
2. If you can open a browser: the page must show no red "data problems" bar and no console errors. Play the flow as each person to the "journey done" card. Click each tab, a screen, Next, All changes, and links like `#ios/3` (screen 3 on the iOS tab) and `#all/guest/4` (screen 4 in the guests' journey).

Then share the page where the team reviews: the PR, a chat, or a hosted page. It works in Chrome 123, Safari 17.5 and Firefox 126 or newer.
