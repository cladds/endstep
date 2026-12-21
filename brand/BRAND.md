# Endstep brand v3

Tournament-graphic look: flat colour, heavy condensed italic type, no gradients, no glow.

## Logo
- Mark: a card turned 12 degrees with a stepped bottom-right corner (the "end step"). `svg/mark-*.svg`
- Wordmark: ENDSTEP in Barlow Condensed 800 italic, uppercase.
- Lockup: red mark + black wordmark on white; red mark + white wordmark on black; all white on red.
- App icon / favicon: white mark on red rounded square (`svg/app-icon.svg`), or red on black (`svg/app-icon-dark.svg`).
- Minimum mark size 16px. Clear space around the lockup = half the mark's height.

## Colour
Greys are neutral (no blue cast). Changed 21 Dec 2026 from the blue-leaning #EEF0F3 / #F6F7F9 / #D9DDE3 / #5B6170.

| Name | Hex | Dark mode | Use |
|---|---|---|---|
| Cut red | #E5262E | #E5262E fill, #FF4A51 text | Brand mark, logo, buttons and other actions, live marker, cut line, bans and negative deltas. Not for links, names, kickers or bars. White text on it |
| Black | #111214 | #000000 chrome | Type, header bar, table headers, format badges |
| White | #FFFFFF | page #0E0E0F | Page ground |
| Table | #EFEFEF | #18181A | Panels, placeholders for missing art |
| Stripe | #F7F7F7 | #121213 | Alternate table rows |
| Rule | #DCDCDC | #2B2B2D | Borders, dividers, flag edges |
| Slate | #5F5F5F | #A3A3A3 | Secondary text, kickers |
| Champion | #FFD23F | #FFD23F | 1st place and winners only. Black text on it |

Links are `--fg` (text colour). Links inside paragraphs get a `--rule` underline that turns to the text colour on hover.

## Shape
- 2px radius on chips, badges, buttons, panels, faces and inputs. No pills. Full card images keep their printed corner.
- Chips: Barlow Condensed 700, 13px uppercase. Selected = solid ink/white swap, unselected = 1px `--rule` outline.

## Tables
- Black header with 13px condensed labels. 44px rows, `--stripe` on even rows, hover = `--hover` plus a 2px `--fg` bar on the left.
- Stat columns (`td.num`): Barlow Condensed 700 18px, tabular numbers, right-aligned.
- A table with no rows never renders its header.

## Art
- Hero faces: square crop of the card's art box (`components/HeroFace.tsx`). Flesh and Blood crops are stored by `scripts/art/crop-archetypes.ts`; Pokémon is cropped in CSS from the hotlinked scan. Show "© Legend Story Studios" wherever FaB card images appear (site footer).
- Placeholder: a flat `--table` square with the first letter, the same size as the face.
- Flags: flag-icons SVGs (MIT) at 20x14 with a 1px `--rule` edge, vendored in `public/flags`. No emoji flags.

## Type
- Display, labels, nav, badges, table headers: Barlow Condensed 700 / 800 / 800 italic, uppercase.
- Body: Barlow 400 / 500 / 600.
- Self-hosted via @fontsource packages (no Google Fonts call).

## Voice
- Tagline: "Who made the cut. What they played."
- Short, factual, scoreboard tone. Numbers over adjectives.

## Files
- `svg/` vector marks and app icons
- `png/profile-400.png`, `png/profile-dark-400.png` social avatars
- `png/banner-x-1500x500.png` X / Bluesky header
- `png/banner-youtube-2560x1440.png` YouTube channel art (logo sits in the safe area)
- `png/og-1200x630.png` link preview (also at public/og.png)
- `png/top8-template-1080x1350.png` Instagram results post template
- `png/lockup-on-white.png`, `png/lockup-on-black.png`
- `png/app-icon-1024.png`
- Source designs: the Endstep brand canvas in Claude
