# Cast Call design system

The daily edition reads like a printed film programme. Warm paper, ink, a burgundy masthead accent and a single camera plate establish the lobby. The timed prompt gives the title, year, player controls and clock the full reading column. Movie artwork enters at the reveal.

## Type and layout

| Role | Treatment |
| --- | --- |
| Wordmark, film titles, editorial headings, award numbers | Locally served DM Serif Display, regular weight. Italic marks the second word of the lobby headline. |
| Navigation, forms, instructions and records | Locally served DM Sans. Use an actual heading or label for each control. |
| Edition, year, time, score and table metadata | Locally served IBM Plex Mono, tabular numerals, modest tracking. |
| Measure | 1,120px shell, 880px records, 740px gameplay and 600px forms. Fluid outer gutters run from 16px to 68px. |
| Rhythm | A 4px base, 8–16px within controls, 20–32px between related groups and larger space around the edition. Single rules divide sections. |
| Shape | 4px control corners, square artwork and score bands. Focus uses a 3px blue outline with a 3px offset. |

Tailwind v4 theme tokens in `src/app/globals.css` define the paper, foreground, primary action, border, control radius and font roles. Use `data-tone` for a scored answer. The shared tier definitions in `src/lib/scoring.ts` supply names, symbols and award values.

| Tier | Points | Ink | Contrast on paper |
| --- | ---: | --- | ---: |
| Blockbuster | 10 | Grey #535751 | 6.81:1 |
| Box Office Hit | 15 | Blue #285887 | 6.84:1 |
| Fan Favourite | 30 | Green #376543 | 6.25:1 |
| Cult Classic | 60 | Purple #694487 | 6.99:1 |
| Hidden Gem | 85 | Amber #80530D | 6.14:1 |
| Deep Cut | 100 | Crimson #A02342 | 6.90:1 |

The reveal prints the full tier name beside the amount. Deep Cut adds a double rule and a single 320ms entrance. Reduced motion removes the entrance and timer interpolation. The five classic tiers keep their original labels and sharing symbols. Zero-point outcomes display the specific reason.

## Components and interactions

- The source-owned `ui` folder follows the shadcn/ui component pattern. Button uses the existing CVA variants for primary actions, outlines and quiet secondary actions. Input forwards native attributes and the React ref. Table supplies a horizontal scrolling container around semantic table markup. The project originally had CVA and native controls with no Radix or Base UI runtime. The existing native dialog already provides focus containment, Escape and return of focus. [Input](https://ui.shadcn.com/docs/components/base/input) · [Table](https://ui.shadcn.com/docs/components/base/table)
- Public navigation marks the current page with an underline and `aria-current`. Period and authentication selectors expose `aria-pressed`. At narrow widths the masthead and navigation occupy separate rows. Each primary action and navigation control has a minimum height of 44px.
- The round input receives focus on start and advance. Its description includes the film and round number. Reveal headings receive focus after resolution. The countdown announces the five-second warning once. A closed browser resumes against the original server deadline.
- Lucide supplies action and status icons. Text accompanies each essential cue. Motion respects the player’s reduced-motion preference. A failed poster has a reserved frame and film fallback. Actor portraits may be absent.
- Career statistics load Recharts on demand. The two series share a 0–100 axis and the exact values are also available in a keyboard-operable data table. Score distribution lists each band and count in text. Leaderboards use table headers and row labels.
- Form submissions use a pending label or a disabled action. Loading records announce a status. Errors appear inline with a recovery action when appropriate. Empty record views explain how the first entry is earned. The editorial desk retains collapsible evidence and audit forms.
- For every layout change, exercise 320, 390, 768, 1,024 and 1,440px widths with real titles. Inspect screenshots, keyboard focus, long names, forced image failure, reduced motion and records across scoring eras. [Visual acceptance evidence](milestone-3.6.md#visual-review)
