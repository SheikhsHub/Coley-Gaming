# All Here — brand masters

Mark variant B from the revision-2 head-to-table study: four people at a square table, seen from above.

| File | Use |
|---|---|
| `all-here-mark.svg` | Symbol. 128 viewBox: table 56 at (36,36), corner 16; heads r 12 at (76,19), (109,76), (52,109), (19,52). Gap 5, clockwise offset 12. |
| `all-here-lockup.svg` | Horizontal lockup, wordmark outlined (Outfit Bold 700, 82 units, tracking −0.025em; gap to name = one head, 24). |
| `all-here-lockup-editable.svg` | Same with live text (needs Outfit installed). |
| `all-here-app-icon.svg` | Butter tile #F6DE86, charcoal mark #25242A at 64%. |
| `all-here-favicon-16.svg` | 16 px only. Redrawn on the pixel grid (table 48, gap 8, offset 20) because the main mark merges at 16 px. |

In the app (`src/ui/Logo.tsx`) the mark uses `currentColor`, so it follows light and dark mode. The fourth head turns `--pink` only when every seat is filled. Favicons and app icons stay one colour.
