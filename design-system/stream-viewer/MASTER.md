# Stream Viewer — Design System (v2, "Quiet Cinema")

Direction: **Plex / Apple TV** — calm, content-first, poster-led. The interface is a quiet frame; the
thumbnails and the video are the colour. Mobile-first (iPhone), desktop is a comfortable second layout.

## Principles (the rules a human designer would hold us to)

1. **Content is the colour.** Chrome is neutral. One accent (amber) is used only for: primary action,
   playback progress, active/selected state, focus ring. If everything is accented, nothing is.
2. **No decoration without a job.** No glow, no aurora gradients, no glass cards, no coloured shadows.
   The only blur in the product is the top bar, bottom tab bar and player controls — where content
   scrolls/plays underneath and legibility needs help.
3. **Depth by lightness, not shadow.** Surfaces step up in lightness (`--surface-1` → `-3`), separated by
   hairlines (`--line`). Shadows appear only on floating layers (popover, dialog, toast).
4. **Modest radii.** 6 / 10 / 14 px. Pills only for chips and badges. Nothing is a bubble.
5. **One type family, few sizes.** Inter, tabular numerals for time. Sentence case everywhere — no
   letter-spaced uppercase labels.
6. **Motion explains, never performs.** 120–240 ms, `cubic-bezier(0.2, 0, 0, 1)`. Fades, 2–8 px
   translation, one 1.02 image zoom on card hover. No springs, no bounces. `prefers-reduced-motion` removes all.
7. **Touch first.** 44 px targets on touch, 36 px on pointer devices. Hover is an enhancement; every
   hover affordance has a touch equivalent.

## Colour

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0f0f11` | `#f6f5f2` | page |
| `--surface-1` | `#17171a` | `#ffffff` | cards, panels, inputs |
| `--surface-2` | `#1f1f23` | `#efede8` | buttons, chips |
| `--surface-3` | `#2a2a2f` | `#e4e1da` | hover / pressed |
| `--line` | white 8% | ink 10% | hairlines |
| `--text` | `#f2f2f0` | `#1b1a17` | body, titles |
| `--text-2` | `#b4b4b0` | `#55534c` | secondary |
| `--text-3` | `#8a8a86` | `#6b6860` | meta (≥ 4.5:1) |
| `--accent` | `#e5a00d` | `#b36b00` | the only brand colour |
| `--danger` | `#ef5b5b` | `#c7372f` | destructive |

Theme is **System / Light / Dark**. Stored key: `stream-viewer-theme` (`system` default).

## Type scale (px / line-height)

12/16 meta · 13/18 small · 15/22 body · 17/24 card title · 22/28 section · 30–40/1.1 hero.
Weights 400 / 500 / 600 only. Headings use `letter-spacing: -0.01em`.

## Spacing & layout

4 px base: 4 · 8 · 12 · 16 · 24 · 32 · 48. Container 1320 px, gutter `clamp(16px, 4vw, 40px)`.

- **Home**: top bar → hero (one featured title) → Continue Watching rail → Recently Added rail → Library grid.
- **Library grid**: 1 column on phones (big thumbnails — hold-to-preview needs space), 2–4 on larger screens.
- **Watch**: video first, title + actions under it, queue beside (≥ 1080 px) or below.
- **Navigation**: top bar (brand, section links, search, settings, lock) ≥ 768 px; iOS-style bottom tab bar
  (Home, Library, Search, Lock) below 768 px.

## Components

- **Card**: 16:9 thumb (radius 10), no box. Title 2 lines max, meta in `--text-3`. Badges top-left, duration
  bottom-right, progress bar along the bottom edge. Hover/long-press shows the live scene preview.
- **Chips**: filters. Selected = inverted (`--text` on `--bg`), never accent-filled.
- **Buttons**: primary (accent), default (surface-2), ghost (transparent), danger.
- **Dialogs**: centred on desktop, bottom sheet on phones; scrim `rgba(0,0,0,.6)`.
- **Player controls**: gradient scrim, 3 px track growing to 6 px on hover/scrub, accent fill, white knob.

## Accessibility

Focus ring: 2 px accent, 2 px offset, `:focus-visible` only. Contrast ≥ 4.5:1 for all text in both themes.
All icon-only buttons have `aria-label`. Respect `prefers-reduced-motion`.
