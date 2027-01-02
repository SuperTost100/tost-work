# Tost Work design system: foundations

Tost Work is a desktop app for using ChatGPT or Claude on your own documents. It looks like paper on a desk: warm surfaces, ink for text and for the main action, taupe for the second line of a headline, and no accent colour. The approved look stays, and most of what is proposed here reduces the number of variants.

`as today` means the app already follows the rule and `proposed` means the rule changes something. Values come from `mockups/v04-design-system/system.css`. The [README](README.md) explains the marks and lists Tost's eight decisions of 2 January 2027.

## Principles

- **Few boxes.** Lists are plain rows divided by hairlines. Boxes are for the composer, the document and notices (`as today`). The finished task screen breaks this rule, because a panel-coloured box holds the sheet and a bordered card sits next to it (`apps/desktop/src/renderer/src/styles/app.css:1677`, `apps/desktop/src/renderer/src/styles/app.css:1991`).
- **Real things instead of decoration.** A file is shown as a small page, and the document is the brightest thing on the screen (`as today`).
- **The composer stays clean.** It holds the text, the attachments and the research button, and the send button. The project and the model sit under it as plain text (`as today`).
- **State is written.** A status is a word in a small mono tag, and the tag turns ink when the user has to act (`as today`). A mark such as a dot can stand next to a word or replace it in a narrow row, where it keeps the word as its accessible name.
- **One solid ink button in a group.** It is the main action, and it is never the one that deletes (`as today`).

These patterns are banned (`as today`, from the approved look): coloured rules on the left of a block, pulsing live dots, icons inside rounded-square tiles, settings pickers inside the composer's bar, a status dot on every row, and captions where the interface describes itself.

## Content

- The interface exists in Italian and English, and every layout has to hold the longer of the two (`as today`).
- Labels, titles and buttons are in sentence case. Status tags are lowercase, such as "needs you", "to check" and "working" (`as today`).
- A button names its action, and in a dialog it repeats the action in the title (`proposed`). Today some confirmations say only "Delete".
- An error says what happened and what to do next, and it sits next to the thing it is about (`proposed`). Today some errors say only what happened, such as `apps/desktop/src/shared/i18n.ts:1339`.
- An empty list says in one line what will appear there (`proposed`). Today's empty states have six different looks and no shared wording rule.

## Colour

Colour marks a state and doesn't decorate. Amber means "needs you", green means "done", and red means an error or an action that deletes. The one exception is the [file marks](components.md#file-mark), which have a colour for each kind (decision 5B, 2 January 2027).

### Surfaces and lines

| Token | Light | Dark | Use | Mark |
| --- | --- | --- | --- | --- |
| `--canvas` | `#faf8f4` | `#22201d` | window background, dialogs | `as today` |
| `--side` | `#f3f0ea` | `#1b1917` | sidebar | `as today` |
| `--panel` | `#efebe3` | `#2c2925` | notices, tags, segmented controls | `as today` |
| `--paper` | `#ffffff` | `#302d28` | documents, fields, menus, waiting cards | light `as today`, dark `proposed` (today `#2a2723`) |
| `--line` | `#e6e1d8` | `#3f3a34` | borders and dividers | light `as today`, dark `proposed` (today `#36322d`) |
| `--line-2` | `#eeeae3` | `#2f2b27` | hairlines between rows | `as today` |
| `--field-line` | `#958c7e` | `#807869` | edge of a field and of a switch | light `proposed` (today it is `--line`), dark `as today` |
| `--scrim` | `rgba(250, 248, 244, 0.72)` | `rgba(20, 18, 16, 0.7)` | behind a dialog | token `proposed`, because today the values are literals (0.7 in light, `apps/desktop/src/renderer/src/styles/app.css:5392`) |

### Text, actions and states

| Token | Light | Dark | Use | Mark |
| --- | --- | --- | --- | --- |
| `--ink` | `#1b1712` | `#eeeae3` | main text, focus ring | `as today` |
| `--t2` | `#57504a` | `#b7afa4` | secondary text, icons | `as today` |
| `--t3` | `#6b6255` | `#a39b90` | labels, notes, placeholders | light `as today`, dark `proposed` (today `#9d958a`) |
| `--taupe` | `#9c8b73` | `#b9a88f` | second line of a headline, link underline | `as today` |
| `--on-taupe` | `#1b1712` | `#1b1712` | initial on a taupe avatar | token `proposed`, same value as today's literal (`apps/desktop/src/renderer/src/styles/app.css:638`) |
| `--btn` | `#1b1712` | `#eeeae3` | main button, switch that is on | `as today` |
| `--btn-hover` | `#38332d` | `#d9d4cb` | main button, pointer over it | `proposed` (today 0.88 opacity, `apps/desktop/src/renderer/src/styles/app.css:918`) |
| `--btn-active` | `#4a443d` | `#c7c1b7` | main button, pressed | `proposed` (today no pressed state) |
| `--on-btn` | `#faf8f4` | `#1b1712` | text on `--btn` and on `--danger` | `as today` |
| `--hover` | `rgba(27, 23, 18, 0.045)` | `rgba(255, 250, 240, 0.045)` | pointer over a row or a quiet control | `as today` |
| `--sel` | `rgba(27, 23, 18, 0.07)` | `rgba(255, 250, 240, 0.08)` | selected row, pressed control | `as today` for selection, `proposed` for pressing |
| `--text-sel` | `rgba(156, 139, 115, 0.32)` | `rgba(185, 168, 143, 0.34)` | selected text | `as today` |
| `--need` | `#9a5b0b` | `#e3a452` | "needs you" | `as today` |
| `--done` | `#456c32` | `#9cbf7f` | done | light `proposed` (today `#4f7a3a`), dark `as today` |
| `--danger` | `#b23a2b` | `#ec8a7a` | errors, deleting | `as today` |
| `--danger-hover` | `#9c3225` | `#f2a092` | filled red button, pointer over it | `proposed` (today 0.88 opacity, `apps/desktop/src/renderer/src/styles/app.css:908`) |
| `--danger-soft` | `#f4e9e4` | `#3e2f2a` | red button or menu item, pointer over it | `proposed` (today a colour mix, `apps/desktop/src/renderer/src/styles/app.css:898`) |
| `--bubble`, `--on-bubble` | `#24211d`, `#f3efe8` | `#3b3732`, `#f3efe8` | dark floating surfaces and their text | `--bubble` `as today`, `--on-bubble` `proposed` as a token (today a literal, `apps/desktop/src/renderer/src/styles/app.css:2821`) |
| `--del`, `--ins-bg` | `#9b2c1f`, `rgba(79, 114, 50, 0.14)` | `#f0998d`, `rgba(157, 187, 124, 0.22)` | removed and added text | tokens `proposed`, same values as today's literals (`apps/desktop/src/renderer/src/styles/app.css:3552`, `apps/desktop/src/renderer/src/styles/app.css:3556`) |
| `--sprig-1`, `--sprig-2` | `#b3a28b`, `#cfc3ad` | `#8c7d68`, `#665a48` | leaves | light `as today`, dark `proposed` (today the light drawing at 0.5 opacity, `apps/desktop/src/renderer/src/styles/app.css:1020`) |
| `--fk-docx`, `--fk-xlsx` | `#4d5f7a`, `#55692f` | `#9fb1cc`, `#a9be7e` | file mark of a document (slate) and of a spreadsheet (olive) | `proposed` |
| `--fk-pptx`, `--fk-pdf` | `#a0522d`, `#9b2c1f` | `#e0a07c`, `#f0998d` | file mark of a presentation (clay) and of a PDF (brick) | `proposed` |

One more token has no fixed use yet: `--need-soft` (`#f2ebe1` light, `#3d3224` dark) is defined but no component uses it. Today's `--desk` is never read and goes away (`proposed`, `apps/desktop/src/renderer/src/styles/app.css:17`).

### Contrast

These ratios follow WCAG 2 and are measured on the proposed tokens. In light, text is weakest on `--panel`. In dark it is weakest on `--paper`, so the note gives that value too.

| Pair | Light | Dark | Needs | Note |
| --- | --- | --- | --- | --- |
| `--ink` on `--panel` | 15.00 | 12.07 | 4.5 | on dark paper 11.43 |
| `--t2` on `--panel` | 6.66 | 6.67 | 4.5 | on dark paper 6.32 |
| `--t3` on `--panel` | 5.04 | 5.27 | 4.5 | on dark paper 4.99 |
| `--t3` on a selected row, canvas | 4.90 | 4.71 | 4.5 | today 4.37 in dark |
| `--t3` on a selected row, sidebar | 4.59 | 5.14 | 4.5 | |
| `--t3` on paper under `--hover` | 5.49 | **4.38** | 4.5 | not used, see the rule on menus |
| `--t3` on paper under `--sel` | 5.21 | **3.92** | 4.5 | not used, see the rule on menus |
| `--t2` on paper under `--sel` | 6.88 | 4.97 | 4.5 | shortcut in a menu |
| `--need` on `--panel` | 4.56 | 6.68 | 4.5 | on dark paper 6.33 |
| `--done` on `--panel` | 5.13 | 7.01 | 4.5 | on dark paper 6.64, and today 4.23 in light |
| `--danger` on `--panel` | 5.00 | 5.85 | 4.5 | on dark paper 5.54 |
| `--danger` on `--danger-soft` | 4.99 | 5.16 | 4.5 | |
| `--on-btn` on `--btn` | 16.81 | 14.87 | 4.5 | |
| `--on-btn` on `--danger` | 5.60 | 7.20 | 4.5 | |
| `--taupe` on `--canvas` | 3.12 | 7.01 | 3 | large text only, and 2.91 on the light sidebar |
| `--field-line` on `--paper` | 3.32 | 3.14 | 3 | today 1.30 in light and 3.40 in dark |
| `--fk-docx` on `--paper` | 6.49 | 6.29 | 3 | file mark |
| `--fk-xlsx` on `--paper` | 6.09 | 6.76 | 3 | file mark |
| `--fk-pptx` on `--paper` | 5.62 | 6.20 | 3 | file mark |
| `--fk-pdf` on `--paper` | 7.57 | 6.30 | 3 | file mark |
| `--paper` on `--canvas` | 1.06 | 1.19 | none | today 1.09 in dark |
| Focus ring, weakest surface | 15.00 | 11.43 | 3 | panel in light, paper in dark |

### Rules

- `--taupe` never colours text smaller than 26 px, because in light it has only 3.12 on the canvas (`as today` for headlines).
- Every error is red, both the text and its icon, and amber is left for "needs you" (`proposed`). Today the error text is amber (`apps/desktop/src/renderer/src/styles/app.css:5857`, `apps/desktop/src/renderer/src/styles/app.css:6287`) while the failed icon is red (`apps/desktop/src/renderer/src/styles/app.css:573`).
- Anything the user types into has a `--field-line` edge (`proposed`). The composer in light and the sidebar search keep the quieter `--line`, because the shadow of the first and the icon and word of the second already mark them. This reverses a deliberate choice: today light keeps the divider colour, at 1.30 on paper, and only "Increase contrast" darkens it (`apps/desktop/src/renderer/src/styles/app.css:40`).
- Text on a hovered, focused or pressed menu item is never `--t3`, because on dark paper it drops to 4.38 under `--hover` and 3.92 under `--sel`. The shortcut uses `--t2` (`proposed`).
- In dark, a sheet also gets a 1 px `--line` border, because its shadow hardly shows (`proposed`).
- "Increase contrast" in the system darkens `--t3` and both lines (`as today`, `apps/desktop/src/renderer/src/styles/app.css:7104`).
- In forced colours, where backgrounds and shadows disappear, buttons, menus, dialogs, toasts, waiting cards, tags and selected items get a 1 px edge in the text colour, and the focus ring takes the system's highlight colour (`proposed`, not verified in a browser). Today only the list of a select handles this (`apps/desktop/src/renderer/src/styles/app.css:5973`).
- There are two literal colours on purpose: Close on Windows turns `#c42b1c`, the system's own red, with white on it at 5.66 (`proposed`), and a Word page in the preview stays white in both themes (`as today`, `apps/desktop/src/renderer/src/styles/app.css:6132`).

## Type

The interface uses Schibsted Grotesk, and IBM Plex Mono at weight 500 for tags, keys, counts and code (`as today`). Both are under the OFL and ship with the app. The proposal keeps seven sizes, each with a role.

| Role | Size, weight and line height | Letter spacing | Use | Mark |
| --- | --- | --- | --- | --- |
| `display` | 30 / 800 / 1.1 | -0.03em | Home and setup headline, with the second line in taupe | `proposed` (today Home is 700 at -0.025em, `apps/desktop/src/renderer/src/styles/app.css:934`) |
| `title` | 26 / 800 / 1.15 | -0.03em | page title | `as today` (`apps/desktop/src/renderer/src/styles/app.css:2376`) |
| `heading` | 18 / 700 / 1.3 | -0.01em | section and dialog title | `as today` for dialogs (`apps/desktop/src/renderer/src/styles/app.css:5819`), `proposed` elsewhere (today also 16, 20 and 22 px) |
| `sub` | 15 / 600 / 1.4 | 0 | title of a card or an empty state | `as today` (`apps/desktop/src/renderer/src/styles/app.css:1446`) |
| `reading` | 15 / 400 / 1.6 | 0 | answers and long text | `as today` (`apps/desktop/src/renderer/src/styles/app.css:3374`) |
| `body` | 14 / 400 / 1.5 | 0 | the interface | `as today` (`apps/desktop/src/renderer/src/styles/app.css:115`) |
| `meta` | 13 / 400 / 1.4, `--t3` | 0 | notes and details | `proposed` (today 12 and 13 px, with several line heights) |
| `label` | 13 / 500 / 1.4, `--t3` | 0 | name of a group | `as today` (`apps/desktop/src/renderer/src/styles/app.css:3590`) |
| `tag` | mono 11 / 500 / 1 | 0 | tags, counts, keys, shortcuts | `proposed` (today keys are 11 or 12 px and the count is 12 px sans) |
| `code` | mono 13 / 500 / 1.5 | 0 | commands and paths | `proposed` (today 12, 12.5 and 13 px) |

- Five weights are in use: 400, 500, 600, 700 and 800 (`proposed`). Today there is also one 650 (`apps/desktop/src/renderer/src/styles/app.css:8294`).
- Text in the composer is 15 px with a line height of 1.55 (`as today`).
- The wordmark next to the logo is 16 px at 800, which is the one size outside the scale (`as today`, `apps/desktop/src/renderer/src/styles/app.css:253`).
- Numbers in a column use tabular figures and align right (`proposed`).

## Spacing

The scale has thirteen steps: 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48 and 64 px, as `--s-2` to `--s-64` (`proposed`). Today the stylesheets use 42 distances, and 25 of them are off a 4 px grid. The two most used, 10 and 6 px, are in the scale.

These are the usual distances (`proposed`, today each screen sets its own).

| Use | Distance |
| --- | --- |
| Icon and text inside a control | 6 px |
| Buttons in a group | 8 px |
| Icon and text in a row | 10 px |
| Padding of a menu | 4 px |
| Padding of a notice, a card, a choice card, a waiting card and a popover | 12 × 16 px |
| Padding of a dialog and of a side panel | 20 px |

## Corner radii

Corners are soft (decision 2A, 2 January 2027). An element inside another one has the smaller radius.

| Token | Radius | Use | Mark |
| --- | --- | --- | --- |
| `--r-xs` | 4 px | tags, keys, checkboxes | `proposed` (today 4 px for tags and keys, 5 px for the drawn checkbox) |
| `--r-sm` | 6 px | small buttons, chips, icon buttons, segments, tabs, tooltips | `proposed` (today 5 to 8 px) |
| `--r-md` | 8 px | buttons, fields, rows, menu items | `proposed` as a token, and 8 px is today's value for most of them |
| `--r-lg` | 12 px | cards, notices, menus, toasts | `proposed` (today 8 to 14 px) |
| `--r-xl` | 16 px | dialogs, composer | `proposed` as a token, same value as today |

Circles (send, avatar, dot, radio button) and the switch are round (`as today`).

## Control sizes

Controls are compact (decision 1A, 2 January 2027).

| Token | Size | Use | Mark |
| --- | --- | --- | --- |
| `--h-sm` | 28 px | small button, icon button, chip, picker | `proposed` (today 26, 28 and 30 px) |
| `--h-md` | 32 px | button, field, send | `proposed` (today buttons are 32 and fields 36 px) |
| `--h-lg` | 40 px | the one large action of a flow | `proposed` (today there is no large size) |
| `--row` | 32 px | navigation row, menu item | `proposed` (today 30, 32, 34 and 36 px) |
| `--bar` | 44 px | top bar | `as today` |
| `--ctl-text` | 14 px | text in a button or a field | `as today` for buttons, `proposed` for fields (today 15 px) |

- A control can be pressed on an area of at least 24 × 24 px, even when its drawing is smaller (`proposed`). Today a chip's remove button is 18 px and the switch is 22 px tall (`apps/desktop/src/renderer/src/styles/app.css:1167`, `apps/desktop/src/renderer/src/styles/app.css:4896`).
- The sidebar is 248 px wide and the content column 720 px (`as today`). A side panel is 320 px wide (`proposed`, today a range of widths, `apps/desktop/src/renderer/src/styles/app.css:1621`).

## Elevation

There is a flat level and four shadows (`proposed`). Today the stylesheets hold 18 shadows, and the menu shadow is typed in three places.

| Level | Token | Use | Mark |
| --- | --- | --- | --- |
| 0 | none, a 1 px `--line` border | buttons, cards | `as today` |
| 1 | `--shadow-raised` | selected item in navigation, segments and tabs | `as today` (`--raised`, `apps/desktop/src/renderer/src/styles/app.css:39`) |
| 2 | `--shadow-paper` | documents, composer, waiting cards | `as today` for documents (`--page-shadow`, `apps/desktop/src/renderer/src/styles/app.css:37`), `proposed` for the others |
| 3 | `--shadow-menu` | menus, popovers, toasts | `as today` in light (`apps/desktop/src/renderer/src/styles/app.css:5363`), `proposed` in dark (today the light shadow is used there too) |
| 4 | `--shadow-dialog` | dialogs | `proposed` (today the same shape in black, `apps/desktop/src/renderer/src/styles/app.css:5409`) |

In dark a shadow hardly shows, so a level is told by its lighter surface and its 1 px border, and `--shadow-paper` carries a 1 px `--line` ring of its own (`proposed`). The composer has no shadow there and keeps its `--field-line` edge (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1032`).

## States

Every control has the same states, and a component section names only what differs.

| State | Rule | Mark |
| --- | --- | --- |
| Hover | A bordered control darkens its border to `--t3`. A quiet control or a row takes `--hover` and its text turns ink. | `as today`, `proposed` for the rows and toggles that have none today |
| Pressed | A bordered control takes `--panel`. A quiet control or a row takes `--sel`. The main button takes `--btn-active`. | `proposed` (today no control changes when pressed) |
| Focus | One ring: 2 px `--ink`, 2 px away from the control. Inside a row, a tab or a menu it sits 2 px inwards, and on a field it lies on the edge. | `proposed` (today 2 px on most controls, 1 px on fields, and only a border or a background on some, `apps/desktop/src/renderer/src/styles/app.css:5268`, `apps/desktop/src/renderer/src/styles/app.css:5877`) |
| Selected | In navigation, segments and tabs: paper, `--shadow-raised` and weight 500. In a list: `--sel`. On a choice card: a 2 px ink ring. | `proposed` (today six ways) |
| Disabled | 0.5 opacity and the default pointer. | `proposed` (today from 0.35 to 0.6) |
| Busy | The control stays solid, shows a spinner before its label and can't be pressed again. | `proposed` (today 0.75 opacity, `apps/desktop/src/renderer/src/styles/app.css:5350`) |
| Error | Red edge, and the message in red with an icon under the control. | `proposed` (today a line of amber text, no edge) |

- The ring shows only when the user moves with the keyboard (`as today`, through `data-keys`, `apps/desktop/src/renderer/src/styles/app.css:5268`). A field shows its ring on a click too (`proposed`), but the composer doesn't (`as today`, `apps/desktop/src/renderer/src/styles/app.css:5282`).
- Four things are dimmed without opacity so their text stays readable: the send button, a field, a choice card and a row that is off (`proposed`). They use `--t3` on a flat fill.

## Icons

- Icons are MingCute line icons under Apache 2.0, drawn in the colour of the text (`as today`, `apps/desktop/src/renderer/src/lib/Icon.tsx`).
- They are 16 px in controls and rows and 20 px in headings and empty states, with 12 px only inside a tag-sized element (`proposed`). Today seven sizes between 12 and 18 px are on screen, and 17 px is the most frequent (`apps/desktop/src/renderer/src/styles/app.css:142`).
- An icon next to text is `--t2`. It takes a state colour only beside a word that names the state (`proposed`, today the sidebar shows a state with the icon alone).
- An icon-only button has a name for screen readers and a tooltip drawn by the app (`proposed`, today the tooltip is usually the system's).
- No emoji, no filled tiles behind icons (`as today`).

## Motion

There are three durations, `--dur-1` 120 ms, `--dur-2` 180 ms and `--dur-3` 260 ms, and one curve, `--ease` `cubic-bezier(0.2, 0, 0, 1)` (`proposed`). Today there are 8 durations and 5 curves. Leaving takes less time than entering.

| Element | In | Out | What moves | Today |
| --- | --- | --- | --- | --- |
| Hover and press | 120 ms | 120 ms | background, border and text colour | no transition on controls |
| Menu | 180 ms | 120 ms | opacity, scale from 0.97 at the corner where it opens | no transition |
| Toast | 180 ms | 120 ms | opacity, 12 px from below | 220 ms in, 160 ms out |
| Dialog | 260 ms | 180 ms | opacity, 8 px from below, scale from 0.98 | no transition |
| Side panel | 260 ms | 180 ms | opacity, 24 px from the right | no transition |
| Changing screen | none | none | nothing | `as today` |

With reduced motion nothing moves, spins or loops, and only the changes of colour and the fades are left (`proposed`). The working marks show a still frame that can be read. Today six media blocks do this one element at a time, and some transitions have none (`apps/desktop/src/renderer/src/styles/app.css:5918`, `apps/desktop/src/renderer/src/styles/app.css:7236`).

## Working mark

The mark next to the words "working" is the moment people look at the longest. It is a growing sprig (decision 6A, 2 January 2027): a stem draws itself, three leaves open, the sprig rests, and it starts again after 4.8 seconds (`proposed`). With reduced motion it is a still sprig. Today it is three pulsing dots (`apps/desktop/src/renderer/src/styles/app.css:1474`).

The mark is 22 px (`proposed`). It has to be tried at that size on a real screen before it is built, and if it can't be read there the fallback is a thin line that fills (6C).

## Decoration

The only decoration is the sprig from tost.one, and it appears only where there is nothing to work on (decision 7A, 2 January 2027).

- Those places are empty states, first setup, About, the Guide's home, the installers and the empty tray panel (`proposed`). Today the sprig is in setup, About and the Guide's home (`apps/desktop/src/renderer/src/screens/Setup.tsx:380`, `apps/desktop/src/renderer/src/screens/About.tsx:248`, `apps/desktop/src/renderer/src/screens/Guide.tsx:349`).
- There are three drawings, a sprig, a branch and a sprout, whose leaves have a midrib and different sizes (`proposed`). Two neighbouring screens don't show the same one. Today two drawings with three leaves are repeated.
- A sprig takes no clicks and is hidden from screen readers (`as today`).

## Logo

- The mark is a "T" cut out of a rounded square, ink on light and the reverse in dark (`as today`, `apps/desktop/src/renderer/src/lib/Logo.tsx:4`).
- It has four sizes: 20 px in the tray panel, 24 in the sidebar, 28 in setup and 44 in About (`as today`). The welcome card's 22 px becomes 20 or 24 (`proposed`, `apps/desktop/src/renderer/src/components/WelcomeCard.tsx:37`).
- Next to the mark the name is set in Schibsted Grotesk 800 with -0.02em (`as today`, `apps/desktop/src/renderer/src/styles/app.css:253`).
