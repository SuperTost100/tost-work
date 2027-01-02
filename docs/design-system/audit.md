# Tost Work design system: audit of today's app

This is what the app's styles and screens contain at commit `c80e2526`, before any change. The findings are ranked by how much a user notices them. What is proposed for each is in [Foundations](foundations.md) and [Components](components.md).

## How it was made

- **Stylesheets.** A script parsed `apps/desktop/src/renderer/src/styles/app.css` (8,740 lines) and `apps/desktop/src/renderer/src/styles/research.css` (690 lines) with postcss and counted the values as they are written. It counts declarations, not elements on the screen, and it skips the token blocks.
- **Components.** The classes were read together with the TSX that renders them, which also showed the styles nobody uses.
- **Screens.** The built app was opened on 94 screens in each theme at 1280 × 820, and the size of every control was measured in the light theme.
- **References.** Every `file:line` below was opened again at the same commit while this document was written.

## Counts

| What | Distinct values | Detail |
| --- | --- | --- |
| Colour tokens and shadows in `:root` | 23 | 1 is never read, `--desk` |
| Literal colours outside the tokens | 37 | in 63 declarations |
| `color-mix()` expressions | 11 | each used once |
| Font sizes | 17 | 15 are real sizes, and the other two are `0` and `inherit` |
| Font weights | 6 | 400, 500, 600, 650, 700, 800 |
| Line heights | 24 | |
| Letter spacings | 8 | |
| Font stacks | 5 | 2 for the interface font, 3 for mono |
| Spacings | 42 | 25 are off a 4 px grid, and 15 off a 2 px grid |
| Corner radii | 18 | 14 in pixels, plus `0`, `50%`, `999px` and `inherit` |
| Shadows | 19 | `none` is one of them |
| Outline styles and offsets | 6 and 5 | |
| Heights of text buttons | 6 | 26, 28, 30 and 32 px, plus minimums of 30 and 32 |
| Heights of icon buttons | 8 | 18, 20, 24, 26, 28, 30, 32 and 36 px |
| Icon sizes | 10 | 12 to 28 px, logos included |
| Opacities | 12 | 6 of them for disabled controls |
| Durations | 8 | 120 ms to 2.4 s |
| Curves | 5 | the browser's default is one of them |
| `z-index` values | 8 | 1, 2, 3, 5, 20, 30, 50, 60 |
| Inline styles in TSX | 42 | in 22 files |

The most used values are 14 px and 13 px text (100 and 140 declarations), 10 px and 8 px of spacing (148 and 141 times), and 8 px corners (40 declarations).

## Findings

### High: a user can notice these

**F1. Nothing changes when a control is pressed.** Neither stylesheet has an `:active` rule, so a click gets no answer until its result appears. Buttons define only hover (`apps/desktop/src/renderer/src/styles/app.css:891`, `apps/desktop/src/renderer/src/styles/app.css:874`, `apps/desktop/src/renderer/src/styles/app.css:237`).

**F2. The edge of a field is almost invisible in light.** `--field-line` is the divider colour in light (`apps/desktop/src/renderer/src/styles/app.css:41`), with a contrast of 1.30 on paper where 3 is needed. This was a deliberate choice (`apps/desktop/src/renderer/src/styles/app.css:40`), and only "Increase contrast" darkens it (`apps/desktop/src/renderer/src/styles/app.css:7104`). It is used by every form field (`apps/desktop/src/renderer/src/styles/app.css:5865`), the search (`apps/desktop/src/renderer/src/styles/app.css:265`) and the composer (`apps/desktop/src/renderer/src/styles/app.css:1026`). In dark it has its own value and reaches 3.40 (`apps/desktop/src/renderer/src/styles/app.css:67`).

**F3. The dark surfaces run together.** Paper has a contrast of 1.03 on the panel and 1.09 on the canvas (`apps/desktop/src/renderer/src/styles/app.css:50`), so the document doesn't stand out from the page.

**F4. "Needs you" gets lost.** The ink tag is used both when a task asks something and when a result is ready to check (`apps/desktop/src/renderer/src/components/TaskTag.tsx:24`, `apps/desktop/src/renderer/src/components/TaskTag.tsx:37`), and the sidebar adds an amber hand or dot (`apps/desktop/src/renderer/src/components/TaskTag.tsx:71`, `apps/desktop/src/renderer/src/components/TaskTag.tsx:86`). When most rows carry a mark, none stands out.

**F5. Errors have two colours.** Error text is amber, the colour of "needs you" (`apps/desktop/src/renderer/src/styles/app.css:5857`, `apps/desktop/src/renderer/src/styles/app.css:6287`, `apps/desktop/src/renderer/src/styles/app.css:5018`), while the icon of a failed task is red (`apps/desktop/src/renderer/src/styles/app.css:573`).

**F6. Fields have no invalid or disabled state.** There is no `aria-invalid` rule in either stylesheet, and `.input` defines only its focus (`apps/desktop/src/renderer/src/styles/app.css:5861`, `apps/desktop/src/renderer/src/styles/app.css:5874`). An error is a line of text under a field that looks normal.

**F7. The same control comes in many sizes.**

| Control | Heights | Where |
| --- | --- | --- |
| Text button | 26 | `apps/desktop/src/renderer/src/styles/app.css:4184`, `apps/desktop/src/renderer/src/styles/app.css:4725` |
| | 28 | `apps/desktop/src/renderer/src/styles/app.css:2552`, `apps/desktop/src/renderer/src/styles/app.css:4266`, `apps/desktop/src/renderer/src/styles/app.css:6424`, `apps/desktop/src/renderer/src/styles/app.css:6807` |
| | 30 | `apps/desktop/src/renderer/src/styles/app.css:864`, `apps/desktop/src/renderer/src/styles/app.css:1586`, `apps/desktop/src/renderer/src/styles/app.css:6057`, `apps/desktop/src/renderer/src/styles/app.css:8438`, `apps/desktop/src/renderer/src/styles/research.css:664` |
| | 32 | `apps/desktop/src/renderer/src/styles/app.css:878`, `apps/desktop/src/renderer/src/styles/app.css:8693` |
| Icon button | 18 to 20 | `apps/desktop/src/renderer/src/styles/app.css:1167`, `apps/desktop/src/renderer/src/styles/app.css:1607` |
| | 24 to 28 | `apps/desktop/src/renderer/src/styles/app.css:454`, `apps/desktop/src/renderer/src/styles/research.css:112`, `apps/desktop/src/renderer/src/styles/app.css:229` |
| | 30 to 36 | `apps/desktop/src/renderer/src/styles/app.css:2813`, `apps/desktop/src/renderer/src/styles/app.css:1283`, `apps/desktop/src/renderer/src/styles/app.css:6999` |
| Field | 24 to 28 | `apps/desktop/src/renderer/src/styles/app.css:581`, `apps/desktop/src/renderer/src/styles/app.css:800`, `apps/desktop/src/renderer/src/styles/app.css:3116` |
| | 30 to 36 | `apps/desktop/src/renderer/src/styles/app.css:3073`, `apps/desktop/src/renderer/src/styles/app.css:257`, `apps/desktop/src/renderer/src/styles/app.css:3097`, `apps/desktop/src/renderer/src/styles/app.css:5861` |
| | 44 | `apps/desktop/src/renderer/src/styles/app.css:3107` |
| Row | 30 to 36 | `apps/desktop/src/renderer/src/styles/app.css:372`, `apps/desktop/src/renderer/src/styles/app.css:345`, `apps/desktop/src/renderer/src/styles/app.css:3630`, `apps/desktop/src/renderer/src/styles/app.css:318` |

**F8. A 36 px field sits next to a 32 px button.** In the row for the API key the two are on one line (`apps/desktop/src/renderer/src/components/KeyRow.tsx:105`, `apps/desktop/src/renderer/src/components/KeyRow.tsx:116`), and the step shows.

**F9. The finished task puts boxes inside boxes.** A panel-coloured box with a border holds the sheet (`apps/desktop/src/renderer/src/styles/app.css:1677`), and a bordered card sits beside it (`apps/desktop/src/renderer/src/styles/app.css:1991`). The actions in that card are 13 px grey text with no border, so they read as notes (`apps/desktop/src/renderer/src/styles/app.css:2198`).

**F10. Some controls are too small to hit.** The remove button on an attached file is 18 px (`apps/desktop/src/renderer/src/styles/app.css:1167`), the one on an output is 20 px (`apps/desktop/src/renderer/src/styles/app.css:1607`), and the switch is 22 px tall (`apps/desktop/src/renderer/src/styles/app.css:4896`). The minimum in WCAG 2.5.8 is 24 × 24 px. The measured ones are [below](#areas-smaller-than-24--24-px).

**F11. There are two kinds of menu.** A right-click opens a menu drawn by the system (`apps/desktop/src/main/ipc.ts:489`, `apps/desktop/src/main/index.ts:233`), while ⋯ and the pickers open menus drawn by the app (`apps/desktop/src/renderer/src/styles/app.css:5358`). The same actions have two looks.

### Medium: the same thing is drawn in several ways

**F12. The selected state has six looks.**

| Look | Where |
| --- | --- |
| Raised paper, with or without weight 500 | `apps/desktop/src/renderer/src/styles/app.css:361`, `apps/desktop/src/renderer/src/styles/app.css:4848`, `apps/desktop/src/renderer/src/styles/app.css:2370`, `apps/desktop/src/renderer/src/styles/app.css:388`, `apps/desktop/src/renderer/src/styles/app.css:3354` |
| `--sel` | `apps/desktop/src/renderer/src/styles/app.css:2422`, `apps/desktop/src/renderer/src/styles/app.css:5957` |
| `--hover`, the same as the pointer over it | `apps/desktop/src/renderer/src/styles/app.css:5816`, `apps/desktop/src/renderer/src/styles/app.css:1819` |
| Ink fill | `apps/desktop/src/renderer/src/styles/app.css:2471` |
| Ink ring or border | `apps/desktop/src/renderer/src/styles/app.css:5126`, `apps/desktop/src/renderer/src/styles/app.css:4945`, `apps/desktop/src/renderer/src/styles/app.css:2690` |
| Taupe fill, for a pressed toggle | `apps/desktop/src/renderer/src/styles/app.css:1857` |

**F13. Disabled controls have six opacities.**

| Opacity | Where |
| --- | --- |
| 0.35 | `apps/desktop/src/renderer/src/styles/app.css:1852`, `apps/desktop/src/renderer/src/styles/app.css:1864`, `apps/desktop/src/renderer/src/styles/app.css:5304` |
| 0.4 | `apps/desktop/src/renderer/src/styles/app.css:5332`, `apps/desktop/src/renderer/src/styles/app.css:2976`, `apps/desktop/src/renderer/src/styles/app.css:4980` |
| 0.45 | `apps/desktop/src/renderer/src/styles/app.css:2969`, `apps/desktop/src/renderer/src/styles/app.css:5347` |
| 0.5 | `apps/desktop/src/renderer/src/styles/app.css:7218` |
| 0.55 | `apps/desktop/src/renderer/src/styles/app.css:8402` |
| 0.6 | `apps/desktop/src/renderer/src/styles/app.css:1861` |

A busy button has a seventh value, 0.75 (`apps/desktop/src/renderer/src/styles/app.css:5350`).

**F14. The focus ring isn't the same everywhere.** Most controls get 2 px of ink at 2 px of distance (`apps/desktop/src/renderer/src/styles/app.css:5268`). Fields get 1 px on the edge (`apps/desktop/src/renderer/src/styles/app.css:5877`, `apps/desktop/src/renderer/src/styles/app.css:817`), one field gets a 1 px shadow (`apps/desktop/src/renderer/src/styles/research.css:108`), and others change only the border or the background (`apps/desktop/src/renderer/src/styles/app.css:292`, `apps/desktop/src/renderer/src/styles/app.css:4298`, `apps/desktop/src/renderer/src/styles/app.css:4328`, `apps/desktop/src/renderer/src/styles/app.css:8051`).

**F15. Hover depends on the list.** Some rows change their background (`apps/desktop/src/renderer/src/styles/app.css:358`), some also their text (`apps/desktop/src/renderer/src/styles/app.css:384`), one underlines its title (`apps/desktop/src/renderer/src/styles/app.css:1541`), and the search results and the sections of Settings don't react (`apps/desktop/src/renderer/src/styles/app.css:318`, `apps/desktop/src/renderer/src/styles/app.css:2799`).

**F16. Empty states have six looks.** Two have a dashed box (`apps/desktop/src/renderer/src/styles/app.css:2079`, `apps/desktop/src/renderer/src/styles/app.css:4587`), and four are plain text with different sizes and paddings (`apps/desktop/src/renderer/src/styles/app.css:2491`, `apps/desktop/src/renderer/src/styles/app.css:2673`, `apps/desktop/src/renderer/src/styles/app.css:334`, `apps/desktop/src/renderer/src/styles/app.css:8177`).

**F17. Notices have different corners and paddings.** The panel-coloured ones use 8, 10 and 12 px corners and five paddings (`apps/desktop/src/renderer/src/styles/app.css:6297`, `apps/desktop/src/renderer/src/styles/app.css:4729`, `apps/desktop/src/renderer/src/styles/app.css:7401`, `apps/desktop/src/renderer/src/styles/app.css:1428`, `apps/desktop/src/renderer/src/styles/research.css:216`). The paper ones use 12 and 14 px corners (`apps/desktop/src/renderer/src/styles/app.css:7899`, `apps/desktop/src/renderer/src/styles/app.css:8410`, `apps/desktop/src/renderer/src/styles/research.css:434`, `apps/desktop/src/renderer/src/styles/research.css:18`).

**F18. There are two dialog frames.** `.modal` and `.dlg` have the same background, corners and shadow in two separate rules (`apps/desktop/src/renderer/src/styles/app.css:4751`, `apps/desktop/src/renderer/src/styles/app.css:5398`), and the title is written three times (`apps/desktop/src/renderer/src/styles/app.css:4770`, `apps/desktop/src/renderer/src/styles/app.css:4603`, `apps/desktop/src/renderer/src/styles/app.css:5819`).

**F19. There are two borderless buttons.** `.tbtn` is 30 px tall with 10 px of padding and `.btn.quiet` is 32 px with 8 px (`apps/desktop/src/renderer/src/styles/app.css:864`, `apps/desktop/src/renderer/src/styles/app.css:5414`).

**F20. Tooltips come in three kinds.** One of the app's waits 500 ms (`apps/desktop/src/renderer/src/styles/app.css:773`, `apps/desktop/src/renderer/src/styles/app.css:796`), the other appears at once (`apps/desktop/src/renderer/src/styles/app.css:7037`, `apps/desktop/src/renderer/src/styles/app.css:7052`), and 67 elements use the system's through `title`, such as `apps/desktop/src/renderer/src/components/Composer.tsx:260`.

**F21. Small parts are drawn more than once.**

| Part | Versions | Where |
| --- | --- | --- |
| Key | 4 | `apps/desktop/src/renderer/src/styles/app.css:1938`, `apps/desktop/src/renderer/src/styles/app.css:3817`, `apps/desktop/src/renderer/src/styles/app.css:5634`, `apps/desktop/src/renderer/src/styles/app.css:7988` |
| Meter | 3 | `apps/desktop/src/renderer/src/styles/app.css:7221`, `apps/desktop/src/renderer/src/styles/app.css:7199`, `apps/desktop/src/renderer/src/styles/research.css:165` |
| Checkbox | 3 | `apps/desktop/src/renderer/src/styles/app.css:1908`, `apps/desktop/src/renderer/src/styles/app.css:2023`, `apps/desktop/src/renderer/src/styles/app.css:7355` |
| Remove button | 4 | `apps/desktop/src/renderer/src/styles/app.css:1167`, `apps/desktop/src/renderer/src/styles/app.css:1607`, `apps/desktop/src/renderer/src/styles/app.css:7615`, `apps/desktop/src/renderer/src/styles/app.css:8054` |
| ⋯ button on a row | 3 | `apps/desktop/src/renderer/src/styles/app.css:422`, `apps/desktop/src/renderer/src/styles/app.css:454`, `apps/desktop/src/renderer/src/styles/app.css:468` |
| Table | 3 | `apps/desktop/src/renderer/src/styles/app.css:3430`, `apps/desktop/src/renderer/src/styles/app.css:3573`, `apps/desktop/src/renderer/src/styles/app.css:4306` |
| Search field | 2 | `apps/desktop/src/renderer/src/styles/app.css:257`, `apps/desktop/src/renderer/src/styles/app.css:8011` |
| Text for screen readers only | 2 | `apps/desktop/src/renderer/src/styles/app.css:167`, `apps/desktop/src/renderer/src/styles/app.css:6261` |

**F22. Links differ in underline.** The line sits 2 px below the text (`apps/desktop/src/renderer/src/styles/app.css:831`, `apps/desktop/src/renderer/src/styles/app.css:4319`) or 3 px (`apps/desktop/src/renderer/src/styles/app.css:5327`, `apps/desktop/src/renderer/src/styles/app.css:8255`), and it is taupe in some places and the colour of the text in others.

**F23. Green text is below 4.5 in light.** `--done` has a contrast of 4.23 on the panel and 4.42 on the sidebar (`apps/desktop/src/renderer/src/styles/app.css:35`).

**F24. Reduced motion is handled one element at a time.** The chevrons (`apps/desktop/src/renderer/src/styles/app.css:5918`, `apps/desktop/src/renderer/src/styles/app.css:6514`) and the update bar (`apps/desktop/src/renderer/src/styles/app.css:7236`) still move when the system asks for less motion.

### Low: the code is harder to keep consistent

**F25. The values don't form a scale.** There are 42 spacings, 18 radii, 15 font sizes and 18 shadows, and 697 of 1,185 spacing values are off a 4 px grid. Four font sizes are outside the list in the stylesheet's own comment (`apps/desktop/src/renderer/src/styles/app.css:15`): 12.5 (`apps/desktop/src/renderer/src/styles/app.css:6416`, `apps/desktop/src/renderer/src/styles/app.css:7278`, `apps/desktop/src/renderer/src/styles/app.css:7659`, `apps/desktop/src/renderer/src/styles/app.css:7710`), 13.5 (`apps/desktop/src/renderer/src/styles/app.css:8696`), 17 (`apps/desktop/src/renderer/src/styles/app.css:8230`) and 20 px (`apps/desktop/src/renderer/src/styles/app.css:8239`). One title has a weight of 650 (`apps/desktop/src/renderer/src/styles/app.css:8294`).

**F26. Icons have seven sizes between 12 and 18 px.** The default is 17 px (`apps/desktop/src/renderer/src/styles/app.css:142`), and contexts set 12, 13, 14, 15, 16 and 18 px, for example `apps/desktop/src/renderer/src/styles/app.css:1211`, `apps/desktop/src/renderer/src/styles/app.css:1186` and `apps/desktop/src/renderer/src/styles/app.css:7915`.

**F27. Shared values are typed by hand.** The menu shadow is written in three places (`apps/desktop/src/renderer/src/styles/app.css:5363`, `apps/desktop/src/renderer/src/styles/app.css:5936`, `apps/desktop/src/renderer/src/styles/app.css:6031`) and the dialog shadow in two (`apps/desktop/src/renderer/src/styles/app.css:4759`, `apps/desktop/src/renderer/src/styles/app.css:5409`). In dark, both keep the light theme's value. The colours of removed and added text (`apps/desktop/src/renderer/src/styles/app.css:3552`, `apps/desktop/src/renderer/src/styles/app.css:3556`), of the scrim (`apps/desktop/src/renderer/src/styles/app.css:5392`) and of the chevron in a select (`apps/desktop/src/renderer/src/styles/app.css:5885`) are literals.

**F28. Stacking has no plan.** Eight `z-index` values are set where they were needed, from 1 up to 60 for one menu (`apps/desktop/src/renderer/src/styles/app.css:3758`), which puts it above the toasts at 50 (`apps/desktop/src/renderer/src/styles/app.css:6020`).

**F29. Some styles are never used.** No TSX renders `.draft` (`apps/desktop/src/renderer/src/styles/app.css:948`), `.field` (`apps/desktop/src/renderer/src/styles/app.css:4810`), `.scrim` (`apps/desktop/src/renderer/src/styles/app.css:4742`), `.ocard` (`apps/desktop/src/renderer/src/styles/app.css:3205`), `.alts` (`apps/desktop/src/renderer/src/styles/app.css:648`) or `.lights` (`apps/desktop/src/renderer/src/styles/app.css:210`). Several literal colours live only in `.draft` and `.lights`. Class names built from parts at run time would escape this check.

**F30. Some styles are written in the TSX.** There are 42 `style` attributes. Most place something at a computed point, but a few set a size that the stylesheet should own, such as a 30 px button (`apps/desktop/src/renderer/src/screens/Skills.tsx:812`) and the space above an empty page (`apps/desktop/src/renderer/src/screens/Skills.tsx:752`, `apps/desktop/src/renderer/src/screens/Soon.tsx:10`).

## What the rendered app showed

The counts here are of unique elements, so the same button on ten screens counts once. They cover 94 screens in the light theme.

### Button heights

The 283 unique buttons have 32 different heights, because a height also comes from wrapped text and from cards that are buttons. The most frequent ones are these.

| Height | Buttons | What they are |
| --- | --- | --- |
| 32 px | 97 | default, dark and danger buttons, navigation rows, send |
| 28 px | 27 | icon buttons, pickers, tabs, small buttons |
| 30 px | 26 | `.tbtn`, recent tasks, the formatting bar |
| 62 px | 20 | rows of the board |
| 22 px | 12 | switches |
| 33 px | 11 | buttons whose padding sets the height |
| 50 px | 11 | rows of the Guide on two lines |

An 8 px radius is on 150 of the 283 buttons. Form fields are 36 px tall.

### Icons and text

| Icon size | Times on screen |
| --- | --- |
| 17 px | 1,098 |
| 15 px | 462 |
| 16 px | 56 |
| 13 px | 38 |
| 14 px | 30, plus 9 spinners |
| 12 px | 16 |
| 18 px | 7 |

Text appears in 17 sizes and 32 combinations of size, weight and font, including the fonts of the Word documents in the preview. The most frequent are 14 px at 400 (1,773 times), 13 px at 400 (736), 14 px at 500 (385) and 15 px at 400 (367).

### Areas smaller than 24 × 24 px

| Element | Size | Unique elements | Note |
| --- | --- | --- | --- |
| Switch | 38 × 22 | 12 | no label around it that would make the area larger |
| Link as a button, `.link` | 50.5 to 134 wide, 21 or 22.5 tall | 7 | |
| Help link, `.ghelp` | 162.5 × 21 and 251 × 22.5 | 2 | |
| Checkbox in the report dialog | 16 × 16 | 1 | its label is 524 × 21, which is still too short |

Five more entries in the measurement are 1 × 1 px. They are hidden on purpose, and the two inputs among them have a visible label of 84.5 × 30 px. The remove buttons of F10 are not in this list, because none of the measured screens contains one.

## Contrast today

These pairs are below what they need, or close to it. Text needs 4.5, or 3 when it is large, and the edge of a control needs 3.

| Theme | Pair | Ratio | Result |
| --- | --- | --- | --- |
| Light | `--done` on `--panel` | 4.23 | below 4.5 |
| Light | `--done` on `--side` | 4.42 | below 4.5 |
| Light | `--need` on `--panel` | 4.56 | barely passes |
| Light | `--t3` on `--panel` | 5.04 | passes |
| Light | `--taupe` on `--canvas` | 3.12 | large text only |
| Light | `--taupe` on `--side` | 2.91 | below 3, even for large text |
| Light | field border on paper | 1.30 | below 3 |
| Light | `--line` on `--paper` | 1.30 | fine for a divider |
| Light | `--on-btn` on a taupe toggle (`apps/desktop/src/renderer/src/styles/app.css:1857`) | 3.12 | passes for an icon, not for text |
| Light | `--paper` on `--canvas` | 1.06 | the shadow does the work |
| Dark | `--t3` on a selected row | 4.37 | below 4.5 |
| Dark | field border on paper | 3.40 | passes |
| Dark | `--paper` on `--panel` | 1.03 | the sheet disappears |
| Dark | `--paper` on `--canvas` | 1.09 | the sheet hardly shows |

## What was not captured

- The tray panel and the toasts have no screenshot, so their findings come from the stylesheet.
- The system menu looked white in the dark theme in the captures made on Linux. Nobody has checked this on a real desktop.
- Sizes were measured in the light theme only, at one window size.
- Hover, pressed and focus states were read from the stylesheet and not from the screen.
