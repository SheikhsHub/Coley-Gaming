# All Here final brand (approved 14 December 2026)

These files are the masters. They replace the earlier studies in `docs/brand/`, which stay for the record.

| File | Use |
| --- | --- |
| `all-here-mark-light.svg`, `all-here-mark-dark.svg` | The mark on its rounded tile. |
| `all-here-app-icon-light.svg`, `all-here-app-icon-dark.svg` | Full-square icon masters (no rounding: iOS and Android apply their own mask). |
| `all-here-app-icon-light-1024.png`, `all-here-app-icon-dark-1024.png` | 1024 px App Store-ready rasters, no transparency. |
| `all-here-lockup-light.svg`, `all-here-lockup-dark.svg` | Icon left, wordmark right. Dark version is for charcoal or aubergine backgrounds. |
| `all-here-wordmark-ink.svg`, `all-here-wordmark-cream.svg` | "All Here." on its own, with the pink full stop. |
| `generate.py` | Rebuilds every file above from the approved geometry and Fraunces. |

**Mark.** A square table from above with four head-and-shoulder seats in a clockwise pinwheel. Each pair of shoulders sits on one straight table edge and ends where that edge ends. A thin inset rim in the tile colour. Do not redraw, resize parts of or recolour it.

| Appearance | Tile | Table | Top | Right | Bottom | Left |
| --- | --- | --- | --- | --- | --- | --- |
| Light | `#F9D873` | `#25242A` | `#25242A` | `#FFFFFF` | `#A19DA5` | `#E8478B` |
| Dark | `#4A1240` | `#F9D873` | `#F9D873` | `#FFFFFF` | `#B9B3BD` | `#E8478B` |

**Wordmark.** "All Here." in Fraunces, weight 640, soft 100, wonky 1, optical size 144, outlined. The full stop is a `#E8478B` dot.

**Type in the app.** Fraunces for the logo and headings only (screen titles, game titles, hero lines). Nunito 700-900 for everything else. Both are self-hosted in `src/assets/fonts` under the SIL Open Font License.

**Interface colours.** Cream `#FAF8F4`, ink and dark surfaces `#25242A`, butter yellow `#F9D873`, pink `#E8478B`, grey `#A19DA5`, aubergine `#4A1240`.
