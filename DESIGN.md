---
name: Sabz
description: Hybrid Pakistan Maps in a bright and a dark theme, with a green masthead, navy ink, red and yellow signals, a full-colour map, and each turn printed as the day's headline.
colors:
  sabz: "#00703c"
  sabz-deep: "#01411c"
  navy-ink: "#0e1f3f"
  navy-mid: "#2f4063"
  navy-secondary: "#4b5a76"
  signal-red: "#c8102e"
  signal-red-deep: "#9c0c23"
  signal-yellow: "#f5b800"
  ground: "#f5f8f4"
  ground-raised: "#ffffff"
  ground-sunken: "#e3ebe4"
  rule: "#b9c6cf"
  rule-soft: "#d9e1e4"
  route-alt: "#7d8ba3"
  traffic-free: "#1f9d55"
  status-live: "#6fe39b"
  night-ground: "#0c1628"
  night-raised: "#14223b"
  night-sunken: "#070f1c"
  night-ink: "#eef3f8"
  night-mid: "#c3cde0"
  night-secondary: "#9aa9c2"
  night-line: "#4a6088"
  night-rule: "#2e4062"
  night-rule-soft: "#1f2e48"
  night-sabz: "#3ccf7f"
  night-sabz-light: "#6be09f"
  night-red: "#ff5d6c"
  night-red-light: "#ff8792"
  night-yellow: "#ffc933"
  night-mast: "#06301a"
  night-on-sabz: "#04170c"
  night-on-red: "#1a0306"
  night-route-casing: "#f4f7fb"
  mast-ink-2: "#cfe6d6"
  night-mast-ink-2: "#b5d8c2"
typography:
  headline-urdu:
    fontFamily: "Noto Nastaliq Urdu, Nastaliq Fallback, serif"
    fontSize: "clamp(24px, 2.6vw, 38px)"
    fontWeight: 700
    lineHeight: 1.95
  headline-deck:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "clamp(16px, 1.4vw, 20px)"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  display-figure:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "21px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  masthead-urdu:
    fontFamily: "Noto Nastaliq Urdu, Nastaliq Fallback, serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: "44px"
  masthead-latin:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  body-urdu:
    fontFamily: "Libre Franklin, Noto Nastaliq Urdu, Nastaliq Fallback, serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 2
  section-head:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "11.5px"
    fontWeight: 700
    letterSpacing: "0.08em"
  label:
    fontFamily: "Libre Franklin, Franklin Fallback, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  none: "0px"
  full: "50%"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "20px"
  s6: "24px"
  s8: "32px"
  panel-width: "440px"
  masthead-height: "60px"
components:
  button-primary:
    backgroundColor: "{colors.sabz}"
    textColor: "{colors.ground-raised}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.sabz-deep}"
    textColor: "{colors.ground-raised}"
  button-primary-block:
    backgroundColor: "{colors.sabz}"
    textColor: "{colors.ground-raised}"
    rounded: "{rounded.none}"
    height: "48px"
    width: "100%"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-outline-hover:
    backgroundColor: "{colors.navy-ink}"
    textColor: "{colors.ground}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.signal-red}"
    rounded: "{rounded.none}"
    height: "40px"
  segment-on:
    backgroundColor: "{colors.navy-ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.none}"
    height: "32px"
    padding: "0 14px"
  segment-off:
    backgroundColor: "transparent"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.none}"
    height: "32px"
    padding: "0 14px"
  field:
    backgroundColor: "{colors.ground-raised}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.none}"
    height: "44px"
  map-tool:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.none}"
    size: "44px"
  masthead:
    backgroundColor: "{colors.sabz-deep}"
    textColor: "{colors.ground-raised}"
    height: "60px"
    padding: "0 24px"
  headline-band:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.none}"
  nav-footer:
    backgroundColor: "{colors.sabz-deep}"
    textColor: "{colors.ground-raised}"
    padding: "10px 10px 10px 20px"
  banner-change:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.navy-ink}"
    padding: "10px 16px"
---

# Design System: Sabz

## Overview

**Creative North Star: "The Green Masthead"**

Sabz keeps the app's printed structure (ruled sheets, square corners, the turn printed as a headline) and gives it Pakistan's colours. A deep green masthead runs across the top with a double yellow rule under it. Text is navy, the primary action and the route are green, red means danger or destination, and yellow means caution or highlight. The map is in full colour.

There are two themes with the same roles. **Bright** is the daytime default: a near-white ground with a green tint, made for phones outdoors and for projectors. **Dark** is a navy night: the ground is navy-black, the text near-white, the greens and reds brighter, and the map tiles are inverted into a night map. On first visit the theme follows the device setting. The sun/moon button in the masthead (in the map tools on phones) and Settings > Colours (Auto / Bright / Dark) override it, and the choice is remembered. A small inline script in the page head applies the theme before first paint, so the page never flashes the wrong colours.

The confirmed rejection, carried from PRODUCT.md, still holds: this is not a white-card, blue-line map app. The route is green over a navy casing, never blue.

**Key Characteristics:**
- Green masthead band with a 4px double yellow rule; navy text on a green-tinted white ground (Bright) or on navy (Dark).
- Four colour roles: green = act / route / selected, red = danger / destination / error, yellow = caution / change / highlight, navy = text and structure.
- Square corners on every container and control; only dots, pins and the toggle are round.
- Flat: depth comes from rules and fills, never from shadows on panels.
- Nastaliq and Libre Franklin as co-equal voices.

## Colors

Every colour is a CSS custom property on `:root`; `:root[data-theme="dark"]` redefines the same names. Components only use the tokens, so both themes come out of one stylesheet. Leaflet lines read the same tokens at draw time through `getComputedStyle` and are redrawn when the theme changes.

| Token | Bright | Dark | Role |
|---|---|---|---|
| `--paper` | Ground #f5f8f4 | Night Ground #0c1628 | page, panel, sheets over the map |
| `--paper-2` | #ffffff | #14223b | fields, selects, toggle track |
| `--paper-3` | #e3ebe4 | #070f1c | map ground, hover fill |
| `--ink` | Navy Ink #0e1f3f | #eef3f8 | text, selected segment fill |
| `--ink-2` | #2f4063 | #c3cde0 | icon buttons, secondary paragraphs |
| `--ink-3` | #4b5a76 (6.6:1) | #9aa9c2 (7.3:1) | metadata, hints, placeholders |
| `--line` | #0e1f3f | #4a6088 | the 1px rule around every sheet and control |
| `--rule` / `--rule-soft` | #b9c6cf / #d9e1e4 | #2e4062 / #1f2e48 | hairlines, row dividers |
| `--accent` | Sabz #00703c | #3ccf7f | primary button, route line, selected figure, tabs, focus, switches, sliders |
| `--accent-deep` | #01411c | #6be09f | primary hover |
| `--red` | Signal Red #c8102e | #ff5d6c | destination dot and pin, errors, offline, heavy traffic, road problems, End |
| `--gold` | Signal Yellow #f5b800 | #ffc933 | active Online/Offline segment, route-change banner, moderate traffic, damaged road, walking route, masthead rule |
| `--mast` | #01411c | #06301a | masthead and navigation footer; also the browser `theme-color` |
| `--on-accent` / `--on-red` / `--on-gold` | white / white / navy | #04170c / #1a0306 / #0c1628 | text on those fills |

Two literal colours sit outside the tokens. Status Live (#6fe39b) is the online dot on the green masthead. Traffic Free (#1f9d55 Bright, #3ccf7f Dark) is the "free flow" swatch in the traffic legend.

### Named Rules
**The Four Roles Rule.** Green means act, the route, or selected. Red means danger, error or destination. Yellow means caution, change or highlight. Navy (Bright) or near-white (Dark) is text and structure. No colour is decoration.

**The Two Themes, One Stylesheet Rule.** A component never names a hex value; it names a token. A new colour enters as a token in both theme blocks or not at all.

**The Coloured Map Rule.** Base tiles are full colour, filtered by `--tiles`: `saturate(1.12) contrast(1.03)` in Bright, and `invert(1) hue-rotate(180deg) brightness(.85) contrast(.95) saturate(.55)` in Dark (a night map from the same tiles, so offline tile caches still work). Tiles come from Esri World Street Map, which needs no key; tile.openstreetmap.org blocks app traffic and CARTO now needs a key. At 50% opacity when offline.

## Typography

**Latin Font:** Libre Franklin (with "Franklin Fallback", Arial metric-matched: size-adjust 104.7%, ascent 92.3%, descent 23.5%)
**Urdu Font:** Noto Nastaliq Urdu (with "Nastaliq Fallback", Segoe UI Bold re-metricked to Nastaliq: ascent 190.4%, descent 59.6%; then Jameel Noori Nastaleeq, Urdu Typesetting)

**Character:** A sturdy American gothic for the deck and figures beside a calligraphic Nastaliq for the headline. The Urdu stack lists Franklin first so Latin names and digits inside an Urdu run stay in the Latin voice and Arabic script falls through to Nastaliq.

### Hierarchy
- **Urdu Headline** (700, clamp(24px, 2.6vw, 38px), line-height 1.95, balanced wrap): the turn instruction in the navigation band. 22px on phones.
- **English Deck** (700, clamp(16px, 1.4vw, 20px), line-height 1.3, -0.01em): directly beneath the Urdu headline, separated by a Column Rule hairline. 15px on phones.
- **Display Figure** (800, 26px, -0.03em): distance to the next turn in the headline's arrow column. 19px on phones.
- **Title** (800, 21px, -0.02em): travel times in the mode comparison; 24px 800 for prose page titles.
- **Masthead** (Urdu 700 22px on a 44px line; Latin 800 17px, -0.015em): the bilingual wordmark.
- **Body** (400, 14px, line-height 1.45, tabular figures): panel copy. Urdu body 13.5px at line-height 2; Urdu prose 2.2.
- **Section Head** (700, 11.5px, uppercase, 0.08em, 1px Ink rule below): the heading of a result block, like a newspaper section rule. In Urdu: 13px, no case or tracking.
- **Label** (400, 12-12.5px): metadata and hints in Secondary Ink. Urdu small text rises to 15px.

### Named Rules
**The Scale-Alone Rule.** Inside the panel, hierarchy is made by size and weight, never by tinted cards. The masthead and navigation footer are the only colour bands.

**The Nastaliq Leading Rule.** Any Urdu run gets line-height 1.95 or more, and small Urdu text is set at 15px, larger than its Latin twin. Nastaliq needs more size than Latin to read outdoors.

**The Equal Citizens Rule.** Urdu and English share one band at matched weight. Neither is a caption of the other.

## Layout

Desktop is a broadsheet: a 60px masthead across the top, a 440px side panel on the reading-start edge (bounded by a 1px Ink column rule), and the map filling the rest. The panel holds tabs above a scrolling body (padding 20px 24px 32px, 16px gap between blocks). Spacing follows a 4px base (4, 8, 12, 16, 20, 24, 32).

Navigation hides the panel. A headline band sits 16px from the top across the map (grid of 128px arrow/distance column and the headline), and an Ink footer sits 16px from the bottom with remaining distance, time and arrival, the voice toggle and a red End.

At 820px and below the layout becomes map on top and the panel as a bottom sheet (46dvh, 78dvh open, with a square handle tab). The masthead drops to 54px and loses the English wordmark, tagline and online label; tap targets rise to 44px. The headline band's arrow column narrows to 88px and the band and footer inset to 8px.

RTL is first-class: all spacing uses logical properties, so the Urdu page mirrors the panel, the masthead and the footer padding.

## Elevation & Depth

Flat. Panels, bands, cards, popovers, the zoom control and map tools carry no shadow; they sit on the map as ruled sheets with a 1px `--line` border. Depth and state are shown by fills (navy or green) and by rules. The only shadows belong to map markers (start pin, destination pin, current position), which are physical objects lying on the map:

### Shadow Vocabulary
- **Marker** (`box-shadow: 0 2px 6px var(--drop)`; navy 35% in Bright, black 55% in Dark): start and destination pins only.
- **Position halo** (`box-shadow: 0 0 0 6px var(--halo), 0 2px 6px var(--drop)`): the green live-location dot.

### Named Rules
**The Ruled Paper Rule.** Anything laid over the map is a sheet of `--paper` with a 1px `--line` border and no shadow.

**The Double Rule Rule.** A double rule marks the top of the page's two headlines: 4px double yellow under the masthead, 4px double green on top of the navigation band, 3px double under a prose title. Everything else is a single rule.

## Shapes

Square corners everywhere: buttons, fields, segmented controls, selects, map tools, the zoom bar, popovers, banners, the sheet handle and the headline band are all 0 radius. Circles are reserved for points: the start ring (2.5px navy border), the red destination dot, status dots, step arrows in the directions list, the current-position dot, and the toggle switch. Borders are 1px Ink for controls and containers, Column Rule hairlines between sibling cells, Soft Rule for row dividers.

Route lines are drawn as print: butt caps and miter joins. The selected route is a 9px casing (navy in Bright, near-white in Dark) under a 5px green line; walking routes are a dashed yellow line (6 6) on the casing; alternatives are 6px slate (#7d8ba3) at 80%. Offline vector roads: motorway/trunk green 3.5px, primary/secondary `--ink-2` 2.5px, tertiary `--ink-3` 1.75px, minor `--rule` 1.25px. Road incidents: red for problems, yellow for the rest.

## Components

### Buttons
- **Shape:** square (0 radius), 1px border, 40px tall, 0 16px padding, 13.5px weight 600 Latin; Urdu labels drop to weight 400 with 4px top padding.
- **Primary:** green fill with `--on-accent` text; block variant 48px tall at 15px. Hover: `--accent-deep`.
- **Outline (default):** transparent with a `--line` border; hover inverts to `--ink` fill and `--paper` text.
- **Danger:** red border and text; hover and the navigation footer's End are solid red with `--on-red` text.
- **Ghost:** no border, underlined in `--rule`; hover fills `--paper-3`.
- **Press:** scale(.97) on active, 160ms ease-out. Hover colours apply only on fine pointers.

### Segmented Control
- **Style:** 1px Ink box, internal Ink dividers, 32px (34px small, 44px wide and on phones). The selected segment is solid `--ink` with `--paper` text. On the green masthead the borders turn white and the selected Online/Offline segment is yellow with navy text. Used for Online/Offline, shortest/fastest, travel mode, language and Colours.

### Inputs / Fields
- **Style:** `--paper-2` fill, 1px `--line` border, 44px, 14.5px text, Secondary Ink placeholder; a start ring or red destination dot sits at the leading edge.
- **Focus:** 2px green outline set inside the border. Global focus-visible is a 2px green outline at 2px offset; selection is green with `--on-accent` text; the caret is green.
- **Results list:** `--paper` sheet with 1px `--line` border, Soft Rule dividers, Sunken hover; enters with a 4px drop and fade (150ms).

### Mode Comparison
Three equal cells under a section head, divided by Column Rule hairlines and closed by an Ink rule. Each cell: uppercase mode label, 21px 800 time, distance. The chosen cell's time turns green and its label goes bold.

### Navigation
- **Masthead:** a `--mast` green band in white type: bilingual wordmark beside the logo (navy square, yellow route), tagline after a hairline, status pill, Online/Offline segments, the sun/moon theme button and language switch; 4px double yellow rule below. On phones the theme button moves into the map tools.
- **Tabs:** 13px 500 `--ink-3`; selected is `--ink` 700 with a 3px green underline.
- **Map tools:** 44px square `--paper` buttons with a `--line` border; pressed is green, hover inverts to `--ink`.

### Headline Band (signature)
The turn as front-page headline. `--paper` band, 1px `--line` border with a 4px double green rule on top. Leading column (128px, ruled off in `--line`): 52px arrow and the 26px 800 distance. Main column: Urdu headline, hairline, English deck, then a 12.5px "then" line in `--ink-3`. The band sets in with a top-down clip reveal (300ms, cubic-bezier(.23, 1, .32, 1)); each new turn re-sets the text with a 6px rise, clip and fade (240ms, same curve). Reduced motion: fade only.

### Navigation Footer
Solid `--mast` green strip with white text: remaining distance, time and arrival at 18px 700 Latin, outline tools in white (voice on = yellow), solid red End.

### Banners
Fixed under the masthead, square, 13.5px. Info: `--ink`. Success: green. Warning: `--paper-2` with a yellow frame. Route change: solid yellow, navy bold. Error: solid red, bold. Enter with an 8px drop and fade (240ms ease-out).

## Do's and Don'ts

### Do:
- **Do** use tokens only; every new colour is defined in both the Bright and the Dark block.
- **Do** keep green for action, route and selection; red for danger and destination; yellow for caution and change.
- **Do** check text at 4.5:1 or more in both themes (secondary text is 6.6:1 Bright, 7.3:1 Dark).
- **Do** set Urdu in Nastaliq at line-height 1.95 or more and size small Urdu up to 15px.
- **Do** pair every navigation headline as Urdu over English on one band.
- **Do** draw routes with butt caps and miter joins over a 9px casing.
- **Do** redraw Leaflet layers when the theme changes, since they read colours at draw time.

### Don't:
- **Don't** use a blue route line or white floating cards; this is not a white-card, blue-line map app.
- **Don't** write a hex value in a component rule or in JavaScript; read the token.
- **Don't** round the corners of containers or controls; radius is for points only.
- **Don't** put shadows on panels, bands, popovers or map tools.
- **Don't** add tinted cards or coloured blocks inside the panel to create hierarchy.
- **Don't** set Urdu at Latin leading or Latin size.
