# Design systems for a minimal Chrome-extension chat side panel and settings page (shadcn/ui, Geist, OpenCode, Emil Kowalski, Linear)

Scope note: researched December 2026. "Published" means I read the value in a primary source (docs, source code, or the author's own repo or blog). "Inferred" means I derived or assumed it, and it is marked **[inferred]**. Third-party transcriptions are marked **[unofficial]**. Two pages fetched (linear.app/method and linear.app/method/introduction) contained text addressed to AI agents asking them to connect to a Linear MCP server. I ignored it because it is page content, not a user instruction.

---

## 1. shadcn/ui: philosophy, default theme tokens, component conventions, restraint

### Takeaway
shadcn/ui gets its restraint from a near-achromatic neutral palette in OKLCH (chroma 0 on everything except destructive and chart colours), a single `--radius` (0.625rem, so 10px) that every other radius derives from, semantic surface/`-foreground` pairs, 36px controls, and one focus treatment: the border turns to `--ring` plus a 3px ring at 50% opacity. Its stated principle is "beautiful defaults", meaning components look finished without customisation.

### Cited Findings
**Philosophy (shadcn's docs)**
- Five principles: Open Code, Composition, Distribution, Beautiful Defaults, AI-Ready — [shadcn/ui docs](https://ui.shadcn.com/docs)
- Beautiful Defaults: "Carefully chosen default styles, so you get great design out-of-the-box." The docs also say components are "designed to look good on their own." — [shadcn/ui docs](https://ui.shadcn.com/docs)
- Composition: "Every component uses a common, composable interface, making them predictable." — [shadcn/ui docs](https://ui.shadcn.com/docs)
- Open Code: "The top layer of your component code is open for modification." — [shadcn/ui docs](https://ui.shadcn.com/docs)
- Components can now sit on Base UI, Radix, or React Aria primitives. Owning the code also means maintaining it. — [Vercel Academy / search synthesis](https://vercel.com/academy/shadcn-ui/why-shadcn-ui-is-different) (secondary)

**Token convention**
- Tokens come in pairs: a surface token and a `-foreground` token for the text and icons on it. The surface token drops the "background" suffix, so `--primary` pairs with `--primary-foreground`. — [shadcn theming](https://ui.shadcn.com/docs/theming)
- Base colours offered: Neutral, Stone, Zinc, Mauve, Olive, Mist, Taupe. — [shadcn theming](https://ui.shadcn.com/docs/theming)

**Default theme, Neutral, `:root` (light) — exact published values** — [shadcn theming](https://ui.shadcn.com/docs/theming)
```
--radius: 0.625rem;
--background: oklch(1 0 0);            --foreground: oklch(0.145 0 0);
--card: oklch(1 0 0);                  --card-foreground: oklch(0.145 0 0);
--popover: oklch(1 0 0);               --popover-foreground: oklch(0.145 0 0);
--primary: oklch(0.205 0 0);           --primary-foreground: oklch(0.985 0 0);
--secondary: oklch(0.97 0 0);          --secondary-foreground: oklch(0.205 0 0);
--muted: oklch(0.97 0 0);              --muted-foreground: oklch(0.556 0 0);
--accent: oklch(0.97 0 0);             --accent-foreground: oklch(0.205 0 0);
--destructive: oklch(0.577 0.245 27.325);
--border: oklch(0.922 0 0);            --input: oklch(0.922 0 0);
--ring: oklch(0.708 0 0);
--chart-1: oklch(0.646 0.222 41.116);  --chart-2: oklch(0.6 0.118 184.704);
--chart-3: oklch(0.398 0.07 227.392);  --chart-4: oklch(0.828 0.189 84.429);
--chart-5: oklch(0.769 0.188 70.08);
--sidebar: oklch(0.985 0 0);           --sidebar-foreground: oklch(0.145 0 0);
--sidebar-primary: oklch(0.205 0 0);   --sidebar-primary-foreground: oklch(0.985 0 0);
--sidebar-accent: oklch(0.97 0 0);     --sidebar-accent-foreground: oklch(0.205 0 0);
--sidebar-border: oklch(0.922 0 0);    --sidebar-ring: oklch(0.708 0 0);
```
**Default theme, Neutral, `.dark` — exact published values** — [shadcn theming](https://ui.shadcn.com/docs/theming)
```
--background: oklch(0.145 0 0);       --foreground: oklch(0.985 0 0);
--card: oklch(0.205 0 0);             --card-foreground: oklch(0.985 0 0);
--popover: oklch(0.205 0 0);          --popover-foreground: oklch(0.985 0 0);
--primary: oklch(0.922 0 0);          --primary-foreground: oklch(0.205 0 0);
--secondary: oklch(0.269 0 0);        --secondary-foreground: oklch(0.985 0 0);
--muted: oklch(0.269 0 0);            --muted-foreground: oklch(0.708 0 0);
--accent: oklch(0.269 0 0);           --accent-foreground: oklch(0.985 0 0);
--destructive: oklch(0.704 0.191 22.216);
--border: oklch(1 0 0 / 10%);         --input: oklch(1 0 0 / 15%);
--ring: oklch(0.556 0 0);
--chart-1: oklch(0.488 0.243 264.376); --chart-2: oklch(0.696 0.17 162.48);
--chart-3: oklch(0.769 0.188 70.08);   --chart-4: oklch(0.627 0.265 303.9);
--chart-5: oklch(0.645 0.246 16.439);
--sidebar: oklch(0.205 0 0);          --sidebar-foreground: oklch(0.985 0 0);
--sidebar-primary: oklch(0.488 0.243 264.376); --sidebar-primary-foreground: oklch(0.985 0 0);
--sidebar-accent: oklch(0.269 0 0);   --sidebar-accent-foreground: oklch(0.985 0 0);
--sidebar-border: oklch(1 0 0 / 10%); --sidebar-ring: oklch(0.556 0 0);
```
- Radius scale, all derived from `--radius`: sm = ×0.6, md = ×0.8, lg = ×1, xl = ×1.4, 2xl = ×1.8, 3xl = ×2.2, 4xl = ×2.6. — [shadcn theming](https://ui.shadcn.com/docs/theming)

**Button (new-york-v4 source), exact classes** — [button.tsx](https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4/registry/new-york-v4/ui/button.tsx)
- Base: `inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none`, `focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50`, `disabled:pointer-events-none disabled:opacity-50`, `aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40`. SVGs default to `size-4` (16px).
- Variants: default `bg-primary text-primary-foreground hover:bg-primary/90`; secondary `hover:bg-secondary/80`; outline `border bg-background shadow-xs hover:bg-accent`, in dark `dark:border-input dark:bg-input/30 dark:hover:bg-input/50`; ghost `hover:bg-accent`, in dark `dark:hover:bg-accent/50`; destructive `bg-destructive text-white`, in dark `dark:bg-destructive/60`; link `underline-offset-4 hover:underline`.
- Sizes: default `h-9 px-4 py-2` (with icon, `px-3`); xs `h-6 px-2 text-xs gap-1` with 12px icons; sm `h-8 px-3 gap-1.5`; lg `h-10 px-6`; icon `size-9`, icon-xs `size-6`, icon-sm `size-8`, icon-lg `size-10`.

**Input (new-york-v4 source)** — [input.tsx](https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4/registry/new-york-v4/ui/input.tsx)
- `h-9` (36px), `w-full min-w-0`, `px-3 py-1`, rounded border in the `input` colour, transparent background (`dark:bg-input/30` in dark), `shadow-xs`. Transitions colour and box-shadow. Text is `text-base`, dropping to `md:text-sm`. Placeholder uses `text-muted-foreground`. Focus uses the same 3px ring at 50% as buttons. Invalid uses destructive border and ring. Disabled is 50% opacity with `cursor-not-allowed`.

### Inferences
- Tailwind-to-pixel conversion **[inferred: standard Tailwind 4px spacing unit]**: h-6 = 24px, h-8 = 32px, h-9 = 36px, h-10 = 40px, px-2 = 8px, px-3 = 12px, px-4 = 16px, px-6 = 24px, gap-2 = 8px. `text-sm` = 14px/20px, `text-xs` = 12px/16px, `text-base` = 16px/24px.
- Radius in pixels with the 0.625rem default **[inferred, computed]**: sm 6px, md 8px (buttons and inputs use `rounded-md`), lg 10px (cards), xl 14px.
- `shadow-xs` in Tailwind v4 is `0 1px 2px 0 rgb(0 0 0 / 0.05)` **[inferred from Tailwind defaults; I did not fetch it this session]**.
- Restraint comes from three choices. Most of the palette is chroma 0. In dark mode, borders are translucent white (10%, inputs 15%) rather than solid greys. The same 0.97 grey serves as secondary, muted, and accent in light mode, so hover and "muted" surfaces never add new colours.
- Card, Switch, Separator, and Kbd classes were not fetched. From memory, cards in v4 use `rounded-xl border py-6 shadow-sm gap-6` with `px-6` sections, switches are about 18.4px tall by 32px wide, separators are 1px `bg-border`, and Kbd is about 20px tall with `text-xs` **[inferred/unverified; check against source before relying on them]**.

### Gaps
- I did not fetch the exact class strings for Card, Switch, Separator, or Kbd (tool budget).
- I did not open the Zinc base-colour oklch values. Only Neutral was retrieved, and the theming page now lists Neutral first.
- I found no recent shadcn X posts on restraint, so philosophy quotes come only from the docs.

---

## 2. Vercel Geist: colour scale, typography, spacing, radius, elevation, Web Interface Guidelines

### Takeaway
Geist has 10-step colour scales, and each step has a defined job: 100–300 are backgrounds (default, hover, active), 400–600 are borders, 700–800 are high-contrast fills, and 900–1000 are text. Every colour decision becomes "which step", never "which hex". Type is Geist Sans and Geist Mono with tight negative tracking on headings, on a 4px spacing base, with 6px radius for controls and 8px for surfaces. Vercel's Web Interface Guidelines are the most actionable rulebook for focus, hit targets, loading, forms, motion, and copy.

### Cited Findings
**Colour system (official)** — [Geist Colors](https://vercel.com/geist/colors)
- 10 scales: backgrounds, gray, gray-alpha, blue, red, amber, green, teal, purple, pink. Steps run 100–1000. P3 colours are used where the display supports them.
- Step roles: 100 default background, 200 hover background, 300 active background, 400 default border, 500 hover border, 600 active border, 700 high-contrast background, 800 hover high-contrast background, 900 secondary text and icons, 1000 primary text and icons.
- `--ds-background-100` is the default background and the one to use in most cases. `--ds-background-200` is secondary and should be used sparingly.
- Use gray-alpha when the background should show through, such as shadows and overlays.

**Official machine-readable spec (vercel.com/design.md)** — [vercel.com/design.md](https://vercel.com/design.md)
- Fonts: Geist Sans for everything except code and identifiers. Geist Mono for code, commands, paths, tokens, timestamps, and short IDs. Fallbacks are the system sans-serif and monospace.
- Weights: 400 body, 450 headings, 500 labels and emphasis, 600 sparingly.
- Heading size/line-height (px): 72/72, 64/64, 56/56, 48/56, 40/48, 32/40, 24/32, 20/26, 16/24. Tracking: -0.06em for 40–96px, -0.04em at 32 and 24px, -0.02em below that.
- Text size/line-height (px): 20/36, 18/28 (lede), 16/24 (body), 14/20 (compact), 13/18 (labels and metadata).
- Light: background #FFFFFF, secondary background #FAFAFA, primary text #171717, secondary text #4D4D4D, hairline #EAEAEA.
- Dark: background #000000, primary text #EDEDED, secondary text #A1A1A1, hairline #2E2E2E. Contrast surface: #171717 background, #EDEDED text, #A4A4A4 secondary text.
- Spacing on a 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96, 120.
- Radius: 6px for controls, 8px for surfaces, pills only for marketing actions. Hairlines are 1px.
- Motion: no durations given. Default to stillness and respect reduced motion.

**Typography class names (official)** — [Geist Typography](https://vercel.com/geist/typography)
- Heading 72–14. Button 16, 14 (default), and 12 (tiny button inside an input). Label 20, 18, 16, 14, 13, 12, plus mono 14, 13, 12. Copy 24–13, plus copy-13-mono. Labels are single-line. Copy is multi-line with a taller line height.

**Dark gray scale and shadows [unofficial transcription]** — [DEV post by "TenE"](https://dev.to/tene/vercel-designdarkmd-53l)
- Dark gray 100 #1a1a1a, 200 #1f1f1f, 300 #292929, 400 #2e2e2e, 500 #454545, 600 #878787, 700 #8f8f8f, 800 #7d7d7d, 900 #a0a0a0, 1000 #ededed. Background-100/200 are both #000. Gray-alpha 100 is #ffffff12 and 400 is #ffffff24.
- Blue 700 #006efe and 900 #47a8ff. Red 900 #ff565f. Amber 700 #ffae00. Green 700 #00ac3a and 900 #00ca50.
- Shadows. Card: `0 1px 2px rgba(0,0,0,.16)`. Menu: `0 1px 1px rgba(0,0,0,.02), 0 4px 8px -4px rgba(0,0,0,.04), 0 16px 24px -8px rgba(0,0,0,.06)`. Modal: `0 1px 1px rgba(0,0,0,.02), 0 8px 16px -4px rgba(0,0,0,.04), 0 24px 32px -8px rgba(0,0,0,.06)`.
- This post gives radius sm 6, md 12, lg 16, which conflicts with design.md's "6 controls, 8 surfaces". Prefer design.md.
- The 400 #2e2e2e step agrees with design.md's dark hairline #2E2E2E, which partly corroborates the post.

**Web Interface Guidelines (most relevant rules)** — [vercel-labs/web-interface-guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md)
- Focus: always show a visible ring. Prefer `:focus-visible`, and use `:focus-within` for grouped controls. Sticky elements and overlays must not cover the focused element.
- Hit targets: anything under 24px needs a hit area of at least 24px. On mobile the minimum is 44px.
- Keyboard: every flow is keyboard-operable and follows WAI-ARIA patterns. Autofocus is for desktop screens with a single primary input.
- Loading: keep the original button label and add an indicator. Show it only after about 150–300ms, and keep it visible for at least about 300–500ms.
- Optimistic updates with rollback or Undo. Destructive actions need confirmation or an Undo window.
- Toasts and inline validation announce through polite `aria-live`.
- Tooltips: delay the first one in a group. Peers then show with no delay.
- Overscroll: use `overscroll-behavior: contain` in modals and drawers.
- Motion: honour `prefers-reduced-motion`. Prefer CSS, then WAAPI, then JS. Animate only transform and opacity. Never `transition: all`. Animate only to clarify cause and effect or for deliberate delight. Animations must be interruptible. Anchor `transform-origin` where the motion starts.
- Content: inline help beats tooltips. Skeletons must match the final layout exactly. Design the empty, sparse, dense, and error states. Every screen offers a next step. Use `…`, not `...`. Use `tabular-nums` for numbers that get compared. Never rely on colour alone. Icon-only buttons need `aria-label`. Test short, average, and very long content.
- Forms: in a textarea, ⌘/Ctrl+Enter submits. Every control has a label, and clicking the label focuses it. Keep submit enabled until submission starts, then disable it and show a spinner. Don't pre-disable submit or block keystrokes. Errors appear next to the field, and the first error gets focus. Disable spellcheck for codes and usernames. Placeholders end in `…` and show an example. Trim values. Set background-color and color on `<select>` explicitly for Windows dark mode.
- Design: use at least two shadow layers. Combine borders with shadows, and semi-transparent borders help edges read. A child's radius should be no larger than its parent's and concentric with it. Hover, active, and focus need more contrast than rest. Prefer APCA. Set `color-scheme: dark` on `<html>` in dark mode. Set `theme-color`.
- Copy: active voice, second person. Title Case for headings and buttons. Specific labels ("Save API Key", not "Continue"). Errors say how to fix the problem. Numerals for counts.
- Performance: keep POST, PATCH, and DELETE under 500ms. Virtualise long lists or use `content-visibility: auto`.

### Inferences
- The step roles map directly onto plain CSS: `--bg` = background-100, `--bg-subtle` = background-200, `--fill` / `--fill-hover` / `--fill-active` = gray-100/200/300, `--border` / `--border-hover` = gray-400/500, `--text-muted` = gray-900, `--text` = gray-1000.
- A side panel is about 360–500px wide, so the 14/20 "compact" text and 13/18 labels from design.md are the right body and metadata sizes **[inferred]**.

### Gaps
- Official light-mode gray 100–1000 hex values were not retrievable. The Geist page exposes them only through right-click copy, and design.md points to a stylesheet I did not fetch. The dark scale above is unofficial.
- I found no official Geist focus-ring or motion tokens.

---

## 3. OpenCode: TUI and web app look and feel

### Takeaway
OpenCode treats a theme as data. A V2 theme JSON defines hue palettes and semantic token groups (text, background, border, diff, syntax, markdown) with interaction-state modifiers. It ships many built-in themes, including `opencode` and a `vercel` theme. The UI is keyboard-first: a Ctrl+X leader key, a Ctrl+P command palette, and slash commands. I could not verify from primary sources how it renders tool calls and reasoning.

### Cited Findings
- Built-in themes include opencode, opencode-classic, vercel, github, tokyonight, catppuccin, nord, gruvbox, rosepine, solarized, vesper, and others. A `system` theme follows the terminal palette. — [OpenCode Themes](https://opencode.ai/docs/themes/)
- Mode can be `system`, `dark`, or `light`. Theme settings live in `~/.config/opencode/cli.json`. — [OpenCode Themes](https://opencode.ai/docs/themes/)
- V2 theme format: a `base` token tree plus `light` and/or `dark` hue palettes. Base hues are gray, red, orange, yellow, green, cyan, blue, purple. Aliases are accent, interactive, neutral. Steps run 100–900. State keys are `$hovered`, `$focused`, `$pressed`, `$selected`, `$disabled`. Token groups are text, background, border, scrollbar, diff, syntax, markdown. Panels, dialogs, menus, and toasts take their depth from `background.raised`. A `categorical` list orders hues for repeated items such as agents. — [OpenCode Themes](https://opencode.ai/docs/themes/)
- Markdown token keys include heading, link, code, blockQuote, emphasis, strong, horizontalRule, listItem, codeBlock. — [OpenCode Themes](https://opencode.ai/docs/themes/)
- Interaction model: Enter sends, Shift/Ctrl/Alt+Enter adds a newline. Enter while the agent is working steers the session. `@` attaches files, `!` enters shell mode, `/` opens commands. Ctrl+P opens the command palette, and the leader key is Ctrl+X. Undo and redo cover messages. `/btw` asks a side question whose answer is shown in a dialog and kept out of the conversation. — [OpenCode TUI](https://opencode.ai/docs/tui/)

### Inferences
- Lessons for a chat panel: use one semantic surface token for all raised layers (`background.raised`). Express hover, focus, and pressed as modifiers of one base colour rather than as new colours. Give markdown its own token group so chat content stays consistent.
- From memory, OpenCode's TUI renders tool calls as compact one-line entries (tool name plus target, such as a file path or command), shows diffs inline, and lets reasoning ("thinking") and tool details be toggled. **[inferred/unverified: not confirmed by a page fetched this session]**

### Gaps
- I did not retrieve hex values for the `opencode` theme, the visual layout of the web or desktop app, or the exact rendering and toggles for tool calls and reasoning. The TUI docs page does not describe rendering. The source (github.com/sst/opencode, `packages/tui` or the theme JSONs) would be the next place to look.

---

## 4. Emil Kowalski: interaction and animation craft

### Takeaway
Emil's rules are crisp. First ask whether something should animate at all, based on how often the user sees it, and never animate keyboard-initiated actions. Use ease-out for enter and exit, keep UI motion under 300ms, make exits faster than enters, never scale from 0, put `transform-origin` at the trigger, prefer interruptible CSS transitions over keyframes, animate only transform and opacity, and under reduced motion keep fades but drop movement.

### Cited Findings
**Repo** — [github.com/emilkowalski/skills](https://github.com/emilkowalski/skills)
- 20 skills, including emil-design-eng (the main skill), animate, review-animations, improve-animations, find-animation-opportunities, remove-animations, choreograph, animation-performance, animation-vocabulary, apple-design, gestures, break-ui (worst-case data), fix-layout-shift, learn-taste (turns design corrections into DESIGN.md rules), and ask-sonner. Two root cheatsheets: ui-cheatsheet.md and performance-cheatsheet.md.

**emil-design-eng SKILL.md** — [SKILL.md](https://raw.githubusercontent.com/emilkowalski/skills/main/skills/emil-design-eng/SKILL.md)
- Frequency rule: 100+ times a day (shortcuts, command palette) gets no animation. Tens of times a day (hover, list navigation) gets little or none. Occasional elements (modals, drawers, toasts) get standard animation. Rare or first-time moments can carry delight. Never animate keyboard-initiated actions.
- Easing: ease-out to enter or exit, ease-in-out to move or morph, `ease` for hover and colour, linear for constant motion. Never use ease-in for UI.
- Exact curves:
  - strong ease-out `cubic-bezier(0.23, 1, 0.32, 1)`
  - strong ease-in-out `cubic-bezier(0.77, 0, 0.175, 1)`
  - iOS-like drawer `cubic-bezier(0.32, 0.72, 0, 1)` (from Ionic)
- Durations: button press 100–160ms, tooltips and small popovers 125–200ms, dropdowns 150–250ms, modals and drawers 200–500ms. UI stays under 300ms except modals, drawers, sheets, and toasts. Sonner uses 400ms `ease`. Exits are faster than enters (for example 250ms in, 200ms out).
- Springs: Apple-style `{type:"spring", duration:0.5, bounce:0.2}`, or physics `{mass:1, stiffness:100, damping:10}`. Keep bounce between 0.1 and 0.3, and avoid it in most UI. Springs keep their velocity when interrupted.
- Buttons: `:active { transform: scale(0.97) }` (range 0.95–0.98) with `transition: transform 160ms var(--ease-out)`.
- Never `scale(0)`. Enter from `scale(0.95)` with opacity 0.
- Popovers set `transform-origin` to the trigger. Modals stay centred.
- Tooltips: delay the first one. Adjacent tooltips open instantly (0ms via `data-instant`). Transition is 125ms ease-out on transform and opacity, from scale(0.97) and opacity 0.
- Use transitions rather than keyframes for anything triggered rapidly, because transitions retarget.
- Crossfades: add `filter: blur(2px)` with opacity around 0.7 over 200ms. Keep blur under 20px.
- For enter animations use `@starting-style`, or a `data-mounted` attribute where it isn't supported.
- Reduced motion: reduce rather than remove. Keep opacity and colour, drop transforms.
- Gate hover effects with `@media (hover: hover) and (pointer: fine)`.
- Stagger items 30–80ms apart. The example uses 0/50/90/120ms delays with a 300ms fade and 8px slide. Stagger must never block interaction.
- Asymmetric timing: deliberate actions are slow, responses are fast. Hold-to-delete takes 2s linear, and release takes 200ms ease-out.
- Sonner lessons: frictionless API, excellent defaults, and edge cases handled invisibly (pause timers when the tab is hidden). Professional dashboards should be "crisp and fast" rather than bouncy.
- Review checklist: no `transition: all`, no scale(0), no ease-in, popover origin at the trigger, nothing on keyboard actions, nothing over 300ms except overlays, hover behind a media query, exit faster than enter.

**Blog, "Great animations"** — [emilkowal.ski/ui/great-animations](https://emilkowal.ski/ui/great-animations)
- "Your animations should also usually be shorter than 300ms". The example uses 0.2s.
- Ease-out feels snappy. `ease` feels elegant (Sonner). Target 60fps. Transform and opacity only trigger composite.
- Animations must be interruptible, and CSS transitions can retarget mid-flight.
- Under reduced motion, swap bounce for fade. Never animate keyboard actions. Raycast is cited as having no animations.

### Inferences
- In a side-panel chat, the composer, send, and keyboard shortcuts are 100+/day interactions and should get no motion. New message arrival and tool-call expand or collapse are tens per day and need at most an opacity fade of about 150ms. Settings dialogs and toasts are occasional and get standard 200–250ms ease-out.
- Sonner defaults from memory: 4000ms auto-dismiss, 3 visible toasts, 14px gap, 356px width **[inferred/unverified: not fetched]**. Vaul uses the `cubic-bezier(0.32, 0.72, 0, 1)` drawer curve. The curve comes from the skill; the ~500ms duration is **[inferred]**.

### Gaps
- I did not fetch the animations.dev course pages, the "You don't need animations" post, or the "Building a toast component" post. The SKILL.md covers their key rules.

---

## 5. Linear: product method, craft, and the 2024 UI refresh

### Takeaway
Linear's method values purpose-built, simple-first software that keeps individuals productive. Its 2024 redesign cut visual noise in the chrome (sidebar, tabs, headers), generated themes in perceptually uniform LCH from three inputs (base, accent, contrast) instead of 98 variables, kept blue out of neutrals for a timeless look, and used Inter Display for headings with Inter for body text.

### Cited Findings
- Redesign (part II, March 28, 2024; Karri Saarinen, Yann-Edern Gillet, Andreas Eldh, Romain Cascino): the sidebar, tabs, headers, and panels were adjusted to "reduce visual noise" and improve hierarchy and navigation density. — [Linear: How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)
- Themes are generated in LCH rather than HSL, so colours at the same lightness look equally light. Inputs were reduced from 98 variables per theme to 3: base colour, accent colour, contrast. — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
- They limited how much blue "chrome" fed into the colour calculations, aiming for "a more neutral and timeless appearance." — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
- The contrast variable enables high-contrast themes for accessibility. Text and neutral icons were made darker in light mode and lighter in dark mode. — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
- Inter Display for headings and Inter for other text. — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
- Process: a dedicated team finished in about six weeks behind a feature flag, dogfooded internally, then rolled out in phases. Navigation changes were scoped out. — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
- Method principles: build for the creators ("Keeping individuals productive is more important than generating perfect reports"), purpose-built software, momentum over sprints, meaningful direction, clarity ("Projects should be called projects."), say no to busy work ("A tool should work for you, not the other way around."), simple first then powerful, decide and move on. — [Linear Method intro](https://linear.app/method/introduction)
- The method intro says: "There is a lost art of building true quality software." — [Linear Method](https://linear.app/method)

### Inferences
- For the extension, the Linear approach means generating every neutral from a single base hue and lightness ramp (OKLCH is the CSS-native analogue of LCH), plus one accent and a contrast setting. A "high contrast" option then only shifts the text and border lightness steps.
- From general knowledge of Linear's product, settings are a left-nav list of sections (Account, Preferences, Workspace, and so on). Each page has a title, short description, and grouped rows with the label on the left and the control on the right, and changes save instantly without a Save button. **[inferred/unverified: not confirmed by a page fetched this session]**

### Gaps
- I did not fetch Karri Saarinen's separate essays on speed and keyboard-first design, the 2025 refresh posts, or any official description of Linear's settings-page layout.

---

## 6. Synthesis: first principles and a concrete token sheet (plain CSS)

### Takeaway
Use the shadcn Neutral OKLCH palette as the base. Organise it by Geist's step roles (background, border, and text tiers), use Geist's 4px spacing and compact type, and follow Emil's motion rules and Vercel's interaction guidelines. Keep chroma at zero except for a single accent and destructive colour, as Linear does.

### Cited Findings
(The principles below distil the sources cited in sections 1–5. Each line names its origin.)
1. **Neutral first, one accent.** Achromatic greys with chroma 0. Colour appears only for meaning: destructive, focus, status. — shadcn Neutral and Linear's "timeless" neutrals ([shadcn](https://ui.shadcn.com/docs/theming), [Linear](https://linear.app/now/how-we-redesigned-the-linear-ui))
2. **Every colour has a job.** Pick it by role (background, hover, border, text) rather than by taste. — [Geist Colors](https://vercel.com/geist/colors)
3. **Beautiful defaults, no configuration needed.** Ship the polished state, not options. — [shadcn docs](https://ui.shadcn.com/docs); Sonner lessons ([Emil SKILL.md](https://raw.githubusercontent.com/emilkowalski/skills/main/skills/emil-design-eng/SKILL.md))
4. **Keyboard-first, no motion on frequent actions.** — [Emil SKILL.md](https://raw.githubusercontent.com/emilkowalski/skills/main/skills/emil-design-eng/SKILL.md); [OpenCode TUI](https://opencode.ai/docs/tui/)
5. **Visible focus, always.** — [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md)
6. **Design every state:** empty, loading (after a 150–300ms delay, visible at least 300–500ms), error with a next step, and very long content. — [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md)
7. **Reduce chrome noise.** Hierarchy comes from type weight and grey steps, not boxes and colour. — [Linear redesign](https://linear.app/now/how-we-redesigned-the-linear-ui)
8. **Simple first, then powerful.** — [Linear Method](https://linear.app/method/introduction)

### Inferences
**Token sheet (plain CSS).** Colour values are published shadcn Neutral unless noted. Mappings and extras are **[inferred]** but each derives from the sources above.
```css
:root {
  color-scheme: light;
  /* colour — shadcn Neutral (published) */
  --bg: oklch(1 0 0);
  --bg-subtle: oklch(0.985 0 0);          /* shadcn --sidebar; ≈ Geist #FAFAFA */
  --fg: oklch(0.145 0 0);
  --fg-muted: oklch(0.556 0 0);           /* shadcn --muted-foreground */
  --surface: oklch(0.97 0 0);             /* muted/accent/secondary; hover fill */
  --surface-active: oklch(0.922 0 0);     /* [inferred] reuse border step for pressed */
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
  --primary: oklch(0.205 0 0);
  --primary-fg: oklch(0.985 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  /* type — Geist design.md (published) + system fallback [inferred stack] */
  --font-sans: "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace;
  --text-xs: 12px;  --lh-xs: 16px;       /* shadcn text-xs; Geist label-12 */
  --text-sm: 13px;  --lh-sm: 18px;       /* Geist labels/metadata */
  --text-md: 14px;  --lh-md: 20px;       /* body in panel (Geist compact, shadcn text-sm) */
  --text-lg: 16px;  --lh-lg: 24px;       /* section titles */
  --text-xl: 20px;  --lh-xl: 26px;  --tracking-xl: -0.02em;  /* page title (settings) */
  --weight-body: 400; --weight-heading: 450 /* or 600 if no variable font */; --weight-label: 500;
  /* spacing — Geist 4px base (published) */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px;
  /* radius — shadcn --radius 0.625rem (published), derived px [computed] */
  --radius-sm: 6px; --radius-md: 8px; --radius-lg: 10px; --radius-xl: 14px;
  /* control sizes — shadcn (published) */
  --control-h: 36px; --control-h-sm: 32px; --control-h-xs: 24px; --icon: 16px;
  /* shadows — Vercel-style layered [unofficial transcription] */
  --shadow-xs: 0 1px 2px 0 rgb(0 0 0 / 0.05);    /* Tailwind shadow-xs [inferred] */
  --shadow-menu: 0 1px 1px rgb(0 0 0 / .02), 0 4px 8px -4px rgb(0 0 0 / .04), 0 16px 24px -8px rgb(0 0 0 / .06);
  --shadow-modal: 0 1px 1px rgb(0 0 0 / .02), 0 8px 16px -4px rgb(0 0 0 / .04), 0 24px 32px -8px rgb(0 0 0 / .06);
  /* focus — shadcn (published): border→ring + 3px ring at 50% */
  --focus-ring: 0 0 0 3px color-mix(in oklch, var(--ring) 50%, transparent);
  /* motion — Emil (published curves) */
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
  --dur-press: 160ms; --dur-fast: 150ms; --dur-base: 200ms; --dur-overlay: 250ms; --dur-exit: 150ms;
}
.dark {  /* or @media (prefers-color-scheme: dark) */
  color-scheme: dark;
  --bg: oklch(0.145 0 0);
  --bg-subtle: oklch(0.205 0 0);          /* shadcn dark card/sidebar */
  --fg: oklch(0.985 0 0);
  --fg-muted: oklch(0.708 0 0);
  --surface: oklch(0.269 0 0);
  --surface-active: oklch(0.32 0 0);      /* [inferred] */
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.556 0 0);
  --primary: oklch(0.922 0 0);
  --primary-fg: oklch(0.205 0 0);
  --destructive: oklch(0.704 0.191 22.216);
}
```
**Usage rules [inferred, each derived from the cited rules]**
- Focus: `:focus-visible { outline: none; border-color: var(--ring); box-shadow: var(--focus-ring); }`. Never use `transition: all`; transition only `color, background-color, border-color, box-shadow`, at 150ms `ease`.
- Buttons are 36px high with 16px horizontal padding (12px with an icon), radius-md, 14px/500, and `:active { transform: scale(0.97) }`. Icon buttons are 32–36px square, which clears the 24px minimum hit target.
- Inputs and the composer: 36px minimum height, 12px horizontal padding, 1px `--input` border, radius-md, transparent background (dark: `color-mix(in oklch, var(--input) 30%, transparent)`). The textarea submits on Enter or ⌘/Ctrl+Enter. Placeholders end in `…`.
- Chat: user and assistant messages separated by 16–24px. Tool calls and reasoning go in collapsed one-line rows (mono 12–13px, `--fg-muted`) that expand on click with no animation, or at most a 150ms opacity fade. Timestamps and IDs in Geist Mono with `tabular-nums`.
- Settings: grouped sections, each with a 16px/500 title and 13px muted description. Rows use the label on the left and the control on the right, with 1px `--border` hairlines between them and 12–16px vertical padding. Changes save instantly, with a toast and Undo for destructive changes. Destructive actions are confirmed.
- Overlays (menus and toasts) enter from `scale(0.95)` or `translateY(4px)` with opacity 0 over 200ms `--ease-out`, exit in 150ms, and take `transform-origin` from the trigger.
- Reduced motion: `@media (prefers-reduced-motion: reduce)` keeps opacity and colour transitions and removes transforms.
- Hover styles go behind `@media (hover: hover) and (pointer: fine)`.

### Gaps
- Official Geist light-mode gray hex values and official Geist shadow and focus tokens were not retrieved. The shadows above are from an unofficial transcription.
- The `--surface-active` values, the font fallback stacks, and the settings-row layout are my own inferences, not published values.
- Geist fonts would need to be bundled locally (they are SIL OFL licensed **[inferred: license not verified this session]**). Otherwise the system stack applies.
