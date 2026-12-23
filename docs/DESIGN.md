# Design

The Atlas shares its identity with the merces.ai app: the same type, colors, shapes, labels and chrome. Its pages, words and behavior are its own. This file is the reference for anyone who changes a style. The values live in `src/styles/tokens.css`; components use the tokens and never a hex value of their own.

## Principles

- A quiet record. A white page, near-black text, 1 px hairlines, square corners. No decoration that carries no meaning.
- Meaning in words. Status, confidence, support and freshness are written out. A mark beside a word (a filled, half or dashed disc) adds a shape, never a color code.
- One accent. Near-black (near-white in dark) marks the primary action, the current page and the focus ring.
- Hues belong to data. The four layer-family colors appear only inside data graphics: the bubble universe, activity bars, the radar, the timeline chart, the stack map and the scenario strip.
- Nothing moves. State changes are color changes over 150 ms. Nothing slides, fades, grows or turns, and under reduced motion even the color change is instant.

## Type

| Role | Face | Size | Weight |
|---|---|---|---|
| Display and page titles | Instrument Sans | `--text-display`, `--text-3xl` | 600 |
| Section headings | Instrument Sans | `--text-2xl` to `--text-lg` | 600 |
| Reading text | Instrument Sans | 17 px | 400 |
| Interface text | Instrument Sans | 14 to 16 px | 400 or 500 |
| Labels, table heads, captions | Instrument Sans | 13 px (`--text-xs`) | 500 |
| Code and identifiers | Fragment Mono | 14 px in blocks, 0.9em inline (13 px at least) | 400 |

- Weights are 400, 500 and 600. Never 700.
- 13 px is the floor for any text, and running text stays at 17 px.
- Labels are sentence case with no letter spacing. No small uppercase, no letter-spaced labels, no mono labels.
- Figures in tables and counts use tabular numerals (`font-variant-numeric: tabular-nums`) in the sans face.
- Both faces are self-hosted, latin subset, pinned to exact versions. Instrument Sans is preloaded; the code face is not.

## Color

The page is light unless the reader picks dark with the theme button. The system setting is not read. A stored choice (`atlas:theme`) is kept.

| Token | Role | Light | Dark |
|---|---|---|---|
| `--bg` | Page ground | `#ffffff` | `#0e0f12` |
| `--surface-hover`, `--bg-sunken` | Surface: hover, code, quiet panels | `#f5f6f8` | `#16181c` |
| `--fg` | Text | `#0e0f12` | `#eceef1` |
| `--fg-muted` | Secondary text | `#4a505a` | `#b4b9c2` |
| `--fg-subtle` | Labels, captions, tags | `#5c626d` | `#9aa0aa` |
| `--border` | Hairlines | `#d5d8de` | `#2a2e36` |
| `--border-strong`, `--control-border` | Control edges, scroll edges | `#858b95` | `#6b717b` |
| `--accent` | Primary action, current page | `#0e0f12` | `#eceef1` |
| `--accent-hover` | Primary action under the pointer | `#2b2e35` | `#c9cdd4` |
| `--caution` | Unverified claims, caution notices | `#8a4b08` | `#e3a857` |
| `--warn` | Errors (reserved: no page uses it yet) | `#b42318` | `#f2877d` |

Caution and warning are the only colored text outside data graphics. Every text color holds at least 4.5:1 on the ground it sits on, and every control edge holds 3:1.

### Data graphics

| Family | Light | Dark |
|---|---|---|
| Identity and trust | `#6585d4` | `#6f96f3` |
| Authorization and intent | `#7a863b` | `#788d45` |
| Checkout and orders | `#70499f` | `#725bba` |
| Payment execution and credentials | `#b26887` | `#c25a8e` |

Each hue holds 3:1 or more against the page and the surface in its theme. A graphic reads the hue through `--family-fill`, which `[data-family]` sets. Outside a graphic, every family token (`--family-ink`, `--family-block`, `--family-line`) resolves to a neutral, so a component that names its family still draws in black and gray.

The hues appear only in data graphics and their keys: the home page's dial and activity bars, the bubble universe, the timelines, the radar and stack charts, the persona seat marks and scenario strips, and the legends beside them.

## Shape and depth

- Corners are square everywhere. The radius tokens are all 0. Circles stay circles: bubbles, discs and dots.
- Boxes are drawn with a 1 px line (`--elev-1`, `--elev-2`, or a border in `--border`).
- One shadow, `--elev-3`, for layers that float over the page: menus, the search palette, dialogs, tooltips. In dark it is a 1 px strong line instead.
- A modal backdrop is a flat scrim, `rgb(0 0 0 / 0.5)`, with no blur.
- No glows, gradients, blur, patterned grounds, tick rules or decorative numerals. A scroll edge is a 2 px line in `--border-strong`, not a fade.

## Components

- Primary button: an accent block with text in 600; `--accent-hover` under the pointer; a disabled one is a `--fg-subtle` fill.
- Secondary button: the page ground with a `--border-strong` edge that turns `--fg` under the pointer.
- Ghost button: `--fg-muted` text that turns `--fg` on the surface under the pointer.
- Links: text color, underlined 1 px in `--fg-subtle` at 0.22em; under the pointer the line turns `--fg` at 2 px. Navigation links take a 1.5 px line under the pointer, and the current page a 2 px accent bar.
- Tags: a 1 px `--border` box, 13 px, 500, `--fg-subtle`, no fill. Only caution and warning tags take color.
- Toggle chips: a square box with a square check; a pressed protocol chip stays on the page ground and its check carries the state.
- Notices (callouts): a 2 px rule on the left (the caution color for a caution, the text color otherwise), the title in 600, the text in `--fg-muted`, no tinted box.
- Tables: hairline rows; heads at 13 px, 500, `--fg-subtle`, sentence case.
- Menus: rows at least 40 px tall; the row under the pointer sits on the surface; the current row has a 2 px accent bar.
- Rows: a list of things is a stack of rows, not a grid of cards (the home page's protocols, the personas, the scenarios, the orbit items). Each row sits under a hairline, and one more line closes the list. The name stands on the left at 20 px in 600, the text beside it, the facts on the right as labels and values, all on one baseline. From 640 to 1100 px the facts stand beside the name and its text; on a phone everything stacks under the name. A name that is a link carries the link's underline, its target is the whole row, and under the pointer only that underline changes. Padding is 24 px, down to 16 px in a long list. The styles are `.rows` and `.row` in `src/styles/ui.css`. The glossary and the library keep their own columns on the same lines: text and hairlines share the edges of the column.
- Where a link lands: a heading takes a 2 px bar in the accent, 10 px to its left and as tall as the heading; a row is tinted with `--selection`, 12 px past its text on both sides. The mark stands still.
- Verification dates: the words and the date, such as "Verified 2026-12-22", with no box and no dot. Where a page, an open question or the table on /methodology/ gives its own date, words follow once that date is over 30 or over 90 days before the build, over 90 days in the caution color. Lists and summary panels give the date alone.
- Cards: for one thing set apart, such as a panel of figures or a key-fact tile, not for a list. A 1 px line; under the pointer the line of a card that is a link turns `--fg`. Cards do not lift.
- Code: Fragment Mono 14 px on the surface, a 1 px line, 16 px padding. Inline code is 0.9em with no background.
- Section letters A to T sit in a square with a 1 px edge. Other numbers (scenario numbers, open questions, flow steps) are plain text, never a badge.

## Chrome

- Header: 56 px, the page ground with a hairline under it. The wordmark reads "atlas.merces.ai", with "merces" at full strength and the rest dimmed. The theme button, search and menus sit at the right.
- Footer: the site name and a short description, link columns, the publishing note, then one row with links to merces.ai and app.merces.ai, the build date and the keyboard shortcuts.
- Icons: the merces "m" mark for the favicon, the touch icon and the install icons (`pnpm icons` renders the PNG sizes from `public/favicon.svg`).
- Share cards: light, with the wordmark (`pnpm og`).

## Checks

- `tests/unit/lib/tokens.test.ts` pins the theme rules: light by default, every dark color also defined in light, no system-setting query, and the one floating shadow.
- `pnpm e2e` runs axe on the main pages in both themes; a serious or critical finding, low contrast among them, fails the run.
- `pnpm diagrams` renders the Mermaid diagrams from the same tokens, so a color change in `tokens.css` means a re-render (`pnpm diagrams:check` fails while they are stale).
