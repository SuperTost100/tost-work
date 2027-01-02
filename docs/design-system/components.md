# Tost Work design system: components

Each section says what the component is for, what the screen gives it, and how it looks in every state. `as today` and `proposed` are explained in the [README](README.md), and the shared states (hover, pressed, focus, disabled, busy) are in [Foundations](foundations.md#states). Class names are those of `mockups/v04-design-system/system.css`. Sizes that depend on an open decision show option A first.

## Button

A text button for an action. **Consumer provides** a label that starts with a verb, a variant, a size, and an optional icon before the label.

- Variants: `primary` (ink), default (paper with a border), `quiet` (text only), `danger` (red text) and `danger fill` (red). At rest they look as they do now (`as today`, `apps/desktop/src/renderer/src/styles/app.css:913`, `apps/desktop/src/renderer/src/styles/app.css:878`, `apps/desktop/src/renderer/src/styles/app.css:5414`, `apps/desktop/src/renderer/src/styles/app.css:895`, `apps/desktop/src/renderer/src/styles/app.css:903`). `quiet` also replaces `.tbtn`, a second borderless button that is 30 px tall (`proposed`, `apps/desktop/src/renderer/src/styles/app.css:864`).
- Sizes: small 28 px with 13 px text, medium 32 px with 14 px text, large 40 px with 15 px text, and 10, 12 and 16 px of side padding (`proposed`, decision 1, where option B is 28, 36 and 44). Today text buttons are 26, 28, 30 and 32 px tall with six side paddings (`apps/desktop/src/renderer/src/styles/app.css:4184`, `apps/desktop/src/renderer/src/styles/app.css:2552`, `apps/desktop/src/renderer/src/styles/app.css:1586`, `apps/desktop/src/renderer/src/styles/app.css:878`).
- Hover darkens the border of a default button (`as today`, `apps/desktop/src/renderer/src/styles/app.css:891`). A `primary` one takes `--btn-hover`, `danger` takes `--danger-soft` and a red border, and `danger fill` takes `--danger-hover` (`proposed`, today 0.88 opacity and a colour mix).
- Pressed, focus and disabled follow the shared rules (`proposed`). Today a disabled button is at 0.4, and at 0.5 in Settings (`apps/desktop/src/renderer/src/styles/app.css:5332`, `apps/desktop/src/renderer/src/styles/app.css:7218`).
- A busy button stays solid, shows a spinner and sets `aria-busy` (`proposed`, today 0.75 opacity, `apps/desktop/src/renderer/src/styles/app.css:5350`).
- A group has one `primary` button. Use `danger fill` only in the confirmation (`as today`, `apps/desktop/src/renderer/src/components/ConfirmProvider.tsx:107`).

## Icon button

A square button with an icon and no text. **Consumer provides** the icon, a label for the accessible name and the tooltip, a size, and `aria-pressed` when it is a toggle.

- Sizes: 24, 28 (default) and 32 px, with a 16 px icon, or 20 px in the large one (`proposed`). Today the stylesheet sets eight heights between 18 and 36 px (`apps/desktop/src/renderer/src/styles/app.css:1167`, `apps/desktop/src/renderer/src/styles/app.css:6999`), and the Settings button stretches to 38 px on screen (`apps/desktop/src/renderer/src/styles/app.css:621`).
- Corners are 6 px, and 8 px in the large size (`proposed`, decision 2, today 5, 6, 7 and 8 px).
- At rest the icon is `--t2`. Hover adds `--hover` and turns it ink (`as today`, `apps/desktop/src/renderer/src/styles/app.css:237`).
- Pressed and on take `--sel` (`proposed`). Today an active one is raised paper in the top bar and taupe as a toggle (`apps/desktop/src/renderer/src/styles/app.css:2482`, `apps/desktop/src/renderer/src/styles/app.css:1857`).
- Disabled is 0.5 opacity (`proposed`, today 0.35, `apps/desktop/src/renderer/src/styles/app.css:1852`).

## Send button

The round button that starts a task or sends a message. **Consumer provides** the label and whether there is something to send.

- It is a 32 px circle in `--btn` with a 16 px arrow (`as today` with 1A, `apps/desktop/src/renderer/src/styles/app.css:1283`, and 36 px with 1B).
- Hover takes `--btn-hover` and pressed takes `--btn-active` (`proposed`, today neither exists).
- Disabled is a `--line` circle with a `--t3` arrow, at 4.60 in light and 4.10 in dark (`proposed`). Today it is the ink circle at 0.35 opacity, which still looks active (`apps/desktop/src/renderer/src/styles/app.css:5304`).

## Link

Text that opens something. **Consumer provides** the text and the destination.

- Inside a sentence it is ink with a taupe underline 3 px below, and the underline turns ink on hover (`proposed`). The Guide does this today (`apps/desktop/src/renderer/src/styles/app.css:8255`), while other links sit at 2 px or use the text colour (`apps/desktop/src/renderer/src/styles/app.css:831`, `apps/desktop/src/renderer/src/styles/app.css:4319`).
- `quiet`, for breadcrumbs, is `--t2` with no underline. On hover it turns ink and is underlined (`as today`, `apps/desktop/src/renderer/src/styles/app.css:827`, `apps/desktop/src/renderer/src/styles/app.css:5327`).
- Focus is the shared ring on 4 px corners (`proposed`).

## Field

A label, a control, and a line for a hint or an error. **Consumer provides** the label, the value, and a hint or an error message.

- The control is as tall as a medium button, 32 px, with 14 px text, 10 px of side padding and 8 px corners (`proposed`, decisions 1 and 2). Today it is 36 px with 15 px text, so it sticks out next to a 32 px button (`apps/desktop/src/renderer/src/styles/app.css:5861`, `apps/desktop/src/renderer/src/components/KeyRow.tsx:105`).
- The label is 13 px at 500 in `--t2`, and the hint is 13 px in `--t3` (`proposed`, today the label is `--t3`, `apps/desktop/src/renderer/src/styles/app.css:5836`).
- At rest the edge is `--field-line`, and on hover `--t2` (`proposed`, today `--line` in light and no hover).
- Focus is a 2 px ink ring on the edge, after a click too (`proposed`, today 1 px, `apps/desktop/src/renderer/src/styles/app.css:5877`).
- An error makes the edge red, and the message sits under the field in red with an icon (`proposed`). Today no field has an invalid state and the message is amber (`apps/desktop/src/renderer/src/styles/app.css:5857`).
- Disabled is `--panel` with a `--line` edge and `--t3` text (`proposed`, today no style).
- A **textarea** is three lines tall at least and can be made taller (`proposed`, today five lines, `apps/desktop/src/renderer/src/styles/app.css:2070`).
- A **select** is the same box with a chevron on the right (`as today` for the shape, `apps/desktop/src/renderer/src/styles/app.css:5882`). Its list is a [menu](#menu).
- A **search** field has an icon on the left. In the sidebar it keeps the quieter `--line` edge until hover (`as today` in light at rest, `proposed` in dark and for the hover, `apps/desktop/src/renderer/src/styles/app.css:257` and a second copy, `apps/desktop/src/renderer/src/styles/app.css:8011`).
- An **inline** field, for renaming, is 28 px tall with 6 px corners (`proposed`, today five heights from 24 to 44 px, `apps/desktop/src/renderer/src/styles/app.css:581`, `apps/desktop/src/renderer/src/styles/app.css:3107`).

## Composer

The box where a task is written. **Consumer provides** the text, the attachments, the placeholder, and the project and model shown under it.

- It is paper with 16 px corners and holds the text, then a bar with attach and research on the left and send on the right (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1024`).
- The project and model pickers sit under it, 28 px tall, as plain text with a chevron (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1300`).
- In light it has a `--line` border and `--shadow-paper` (the shadow is `proposed`, today a fainter one of its own, `apps/desktop/src/renderer/src/styles/app.css:1028`). In dark it has a `--field-line` border and no shadow (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1032`).
- Focus is a 2 px ink ring, 2 px outside, and only when the keyboard brought it there. Typing or clicking changes nothing (`as today`, `apps/desktop/src/renderer/src/styles/app.css:5282`).
- While a file is dragged over it, a 2 px dashed `--t3` outline sits 3 px outside (`proposed`, today 1.5 px, `apps/desktop/src/renderer/src/styles/app.css:1036`).
- The text area is at least 76 px tall (`as today` for plain text, `apps/desktop/src/renderer/src/styles/app.css:1045`, `proposed` for the editor, which is 56 px today, `apps/desktop/src/renderer/src/styles/app.css:1075`).
- When the window is narrow, the file name is shortened first and the buttons stay in reach (`proposed`).

## Segmented control

A choice between a few views or filters. **Consumer provides** the options, the selected one, a group label, and an optional count per option.

- The track is `--panel` in light and `--side` in dark, where paper on `--panel` would be only 1.06 apart. It has 8 px corners and 2 px of padding, and each option is 28 px tall with 13 px text and 6 px corners (`proposed`, today 26 px in a 9 px track, `apps/desktop/src/renderer/src/styles/app.css:2352`, `apps/desktop/src/renderer/src/styles/app.css:2360`).
- The selected option is raised paper at weight 500 (`as today`, `apps/desktop/src/renderer/src/styles/app.css:2370`). It also replaces the ink-filled version of the same choice (`proposed`, `apps/desktop/src/renderer/src/styles/app.css:2471`).
- On hover the text turns ink (`proposed` for all, today only for some, `apps/desktop/src/renderer/src/styles/app.css:2468`). The focus ring sits inside the option and a disabled one is at 0.5 (`proposed`).

## Tabs

The files that are open in a task. **Consumer provides** the file names and the selected one.

- A tab has the size and the states of a segment, without the track (`proposed`). Today it has 7 px corners and the selected one doesn't change weight (`apps/desktop/src/renderer/src/styles/app.css:3345`, `apps/desktop/src/renderer/src/styles/app.css:3354`).
- When the tabs don't fit, the row scrolls sideways (`as today`). Today its ends also fade, and `system.css` has no rule for that (`apps/desktop/src/renderer/src/styles/app.css:3329`).

## Choice card

An option that needs a line of explanation, such as the level. **Consumer provides** a title, a short text, and whether it is selected or unavailable.

- It is paper with a 1 px `--line` ring, 12 px corners, 12 × 16 px of padding, a 14 px title at 600 and 13 px text (`proposed`, today two versions, `apps/desktop/src/renderer/src/styles/app.css:4932`, `apps/desktop/src/renderer/src/styles/app.css:5108`).
- Hover darkens the ring to `--t3` (`proposed` for both, today only the second has it, `apps/desktop/src/renderer/src/styles/app.css:6254`).
- Selected is a 2 px ink ring (`as today`, `apps/desktop/src/renderer/src/styles/app.css:4945`, `apps/desktop/src/renderer/src/styles/app.css:5126`).
- Unavailable keeps the ring and turns the text `--t3` (`as today`, `apps/desktop/src/renderer/src/styles/app.css:6269`).

## Switch

A setting that takes effect at once. **Consumer provides** the state and a label that says what is on.

- The button is 38 × 24 px, and it draws a 22 px track with a 16 px thumb (`proposed`, today 38 × 22 with an 18 px thumb, `apps/desktop/src/renderer/src/styles/app.css:4896`).
- Off is an outline in `--field-line` with a `--t3` thumb. On is filled with `--btn` (`proposed` for off, which today is filled with `--line`, and `as today` for on).
- The thumb moves in 180 ms (`proposed`, today it jumps). Disabled is 0.5 opacity (`proposed`, today 0.4, `apps/desktop/src/renderer/src/styles/app.css:4980`).

## Checkbox and radio button

One or more options in a form or a list. **Consumer provides** the label and the state.

- The box is 16 px with a 1.5 px `--t3` border and 4 px corners, and the radio button is a circle (`proposed`). Today two are the system's and one is drawn with 5 px corners (`apps/desktop/src/renderer/src/styles/app.css:1908`, `apps/desktop/src/renderer/src/styles/app.css:2023`, `apps/desktop/src/renderer/src/styles/app.css:7355`).
- Checked fills with `--btn`. The box shows a tick and the radio button a 5 px ring (`proposed`).
- The label is part of the pressable area, which is at least 24 px tall (`proposed`). Disabled is 0.5 opacity (`proposed`).

## Tag

The state of a task, in one or two words. **Consumer provides** the word in lowercase and whether it asks something of the user.

- It is mono 11 px on `--panel` with 4 px corners, and 20 px tall (`as today` except the height, which is 19 px today, `apps/desktop/src/renderer/src/styles/app.css:1454`).
- The ink tag is for states that ask something of the user, "needs you" and "to check" (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1469`, `apps/desktop/src/renderer/src/components/TaskTag.tsx:24`).
- An error is red text on the same background (`proposed`, today a failed task has a grey tag, `apps/desktop/src/renderer/src/components/TaskTag.tsx:43`).
- On a panel-coloured surface the tag is paper (`as today`, `apps/desktop/src/renderer/src/styles/app.css:3145`).

## Dot and count

Small marks for what waits for the user. **Consumer provides** the accessible name, and the number for a count.

- A filled 8 px amber dot means "needs you" and an amber ring means "to check" (`proposed`, decision 3, options A and B). Today, and with option C, a hand means the first and a dot the second (`apps/desktop/src/renderer/src/components/TaskTag.tsx:71`, `apps/desktop/src/renderer/src/components/TaskTag.tsx:86`).
- A count is 18 px tall, `--paper` on `--need`, in mono 11 px (`proposed`, today 12 px at 600 in the interface font, `apps/desktop/src/renderer/src/styles/app.css:6830`).

## Chip

A file or a source attached to something. **Consumer provides** the name, an icon, and an action when it can be removed.

- It is 28 px tall, `--panel`, with 6 px corners and 13 px text, and a long name is cut with an ellipsis (`proposed`, today 7 px corners and two heights, `apps/desktop/src/renderer/src/styles/app.css:1148`, `apps/desktop/src/renderer/src/styles/app.css:1594`).
- On a panel it is paper with a `--line` ring (`proposed`).
- The remove button is a 24 px icon button (`proposed`, today 18 and 20 px, `apps/desktop/src/renderer/src/styles/app.css:1167`, `apps/desktop/src/renderer/src/styles/app.css:1607`).

## Key

A key of the keyboard in the Guide and in the list of shortcuts. **Consumer provides** the key's name or symbol.

- It is mono 11 px in `--t2` on `--panel`, 20 px tall with 4 px corners (`proposed`). Today there are four versions with 11 or 12 px text (`apps/desktop/src/renderer/src/styles/app.css:1938`, `apps/desktop/src/renderer/src/styles/app.css:3817`, `apps/desktop/src/renderer/src/styles/app.css:5634`, `apps/desktop/src/renderer/src/styles/app.css:7988`).

## Menu

A list of actions or choices opened by a button, by ⋯, by a picker or by a right-click. **Consumer provides** the items, their icons and shortcuts, separators, and the current choice for a picker.

- Decision 4 is open. With option A the app draws every menu on every system (`proposed`), and with option B macOS keeps its own right-click menu. Today every right-click opens a system menu (`apps/desktop/src/main/ipc.ts:489`, `apps/desktop/src/main/index.ts:233`), and the buttons open the app's.
- The menu is paper with 12 px corners, 4 px of padding and `--shadow-menu` (`as today` except the padding, which is 5 px today, `apps/desktop/src/renderer/src/styles/app.css:5358`).
- An item is 32 px tall with 8 px corners, a `--t2` icon, and the shortcut on the right in mono `--t2` (`as today` for the height, `apps/desktop/src/renderer/src/styles/app.css:5368`, `proposed` for the shortcut). With `--t3`, the shortcut on dark paper drops to 4.38 on hover and 3.92 on focus.
- Hover takes `--hover` (`as today`, `apps/desktop/src/renderer/src/styles/app.css:5379`). Pressed takes `--sel`, and the item reached with the keyboard takes `--sel` and a ring inside (`proposed`, today it looks like hover).
- The current choice has a tick on the right (`as today` for the model picker, `apps/desktop/src/renderer/src/styles/app.css:1354`). A disabled item is at 0.5 (`proposed`, today 0.45, `apps/desktop/src/renderer/src/styles/app.css:2969`).
- An action that deletes is red and takes `--danger-soft` on hover (`proposed`).
- Separators are 1 px, in `--line-2` in light and `--line` in dark (`proposed` for dark, `apps/desktop/src/renderer/src/styles/app.css:5382`).
- A right-click menu also opens from the keyboard, with Shift + F10 (`proposed`, not checked in today's app).

## Popover

A small panel with text or a source, opened from a mark in the text. **Consumer provides** the content.

- It is a menu surface 300 px wide with 12 × 16 px of padding and 14 px text (`as today` for the source of a skill, `apps/desktop/src/renderer/src/styles/app.css:7875`, except the padding, which is 12 × 14 px today). The citation popover is 392 px today (`apps/desktop/src/renderer/src/styles/research.css:551`).

## Tooltip

The name of a control that shows only an icon, or a name that is cut. **Consumer provides** the text.

- It is `--bubble` with `--on-bubble` text at 13 px, 6 px corners and one line (`proposed`). Today two custom tooltips are 12 px on `--ink` (`apps/desktop/src/renderer/src/styles/app.css:773`, `apps/desktop/src/renderer/src/styles/app.css:7037`), and 67 elements use the system's through `title`.

## Dialog

A question or a short form that stops the rest. **Consumer provides** a title, the body, the main action and what Cancel does.

- It is `--canvas` with 16 px corners and `--shadow-dialog` over `--scrim` with a 2 px blur (`as today` for the look, `apps/desktop/src/renderer/src/styles/app.css:4751`, `apps/desktop/src/renderer/src/styles/app.css:5389`). One frame replaces today's two, `.modal` and `.dlg` (`proposed`, `apps/desktop/src/renderer/src/styles/app.css:5398`).
- It is 520 px wide, or 440 px for a confirmation (`as today` for these two, `apps/desktop/src/renderer/src/styles/app.css:4594`). Today other dialogs go from 500 to 860 px, and `system.css` has no size for them yet.
- The title is 18 px at 700 and is the question. The button repeats the action, and Cancel sits to its left (`proposed` as one rule).
- Esc and a click outside close it (`proposed`, because today a click outside doesn't close all of them, `apps/desktop/src/renderer/src/components/ProjectInstructionsDialog.tsx:41`). Tab stays inside while it is open (`as today`, `apps/desktop/src/renderer/src/lib/keyboardNav.ts`).
- It enters in 260 ms and leaves in 180 ms (`proposed`, today it appears at once).

## Toast

The confirmation of an action just taken. **Consumer provides** one sentence and an optional button that opens the result.

- It is paper with 12 px corners and `--shadow-menu`, at the bottom centre of the page (`as today`, `apps/desktop/src/renderer/src/styles/app.css:6009`, `apps/desktop/src/renderer/src/styles/app.css:6023`).
- Its button is a small button (`proposed`, today 30 px, `apps/desktop/src/renderer/src/styles/app.css:6057`).
- It only confirms, while an error is a [notice](#notice) next to its cause (`proposed`). Today an error of the whole app shows in a toast that looks like any other (`apps/desktop/src/renderer/src/App.tsx:1287`).

## Notice

A message that stays next to what it is about. **Consumer provides** an icon, a title, a text that says what to do, and buttons if something can be done from there.

- It is `--panel` with 12 px corners and 12 × 16 px of padding. The small version has 8 px corners, 8 × 12 px of padding and 13 px text (`proposed`). Today the panel-coloured boxes use radii of 8, 10 and 12 px and at least five paddings (`apps/desktop/src/renderer/src/styles/app.css:6297`, `apps/desktop/src/renderer/src/styles/app.css:4729`, `apps/desktop/src/renderer/src/styles/app.css:7401`, `apps/desktop/src/renderer/src/styles/app.css:1428`, `apps/desktop/src/renderer/src/styles/research.css:216`).
- The title is ink at 600 and the text `--t2` (`as today`).
- The icon is `--t2`, amber when a task waits for an answer, and red for an error (`proposed`). Only the icon is coloured.

## Card

A box for one thing that can be opened, such as a card on the board. **Consumer provides** the content and the action.

- It is paper with a `--line` border, 12 px corners and 12 × 16 px of padding (`proposed`). Today project cards are `--panel` with 14 px corners and board cards are paper with 10 px (`apps/desktop/src/renderer/src/styles/app.css:3023`, `apps/desktop/src/renderer/src/styles/app.css:2678`).
- Use it only when a row isn't enough (`as today`).

## Waiting card

A task that needs the user, on Home, on the board and in the tray panel. **Consumer provides** the tag, the project, the title, the question, and the buttons if it can be answered there.

- Decision 3 is open. With option A it lies on paper with a `--line` border, `--shadow-paper`, 12 × 16 px of padding and an ink tag (`proposed`).
- With option B it takes the amber tint `--need-tint` and has no border. With option C it stays as it is today, a `--panel` box (`apps/desktop/src/renderer/src/styles/app.css:1428`, `apps/desktop/src/renderer/src/screens/Home.tsx:101`).
- On hover its border turns `--t3` (`proposed`). The title is 15 px at 600 and the question 14 px in `--t2`.

## Rows

A line in a list. **Consumer provides** the text, an optional icon, and one element on the right.

| Kind | Size | Selected | Today |
| --- | --- | --- | --- |
| Navigation `.row` | 32 px, 8 px padding and corners, 14 px text | raised paper, weight 500 | 30, 32 and 34 px (`apps/desktop/src/renderer/src/styles/app.css:372`, `apps/desktop/src/renderer/src/styles/app.css:345`, `apps/desktop/src/renderer/src/styles/app.css:3630`) |
| List `.lrow` | at least 48 px, 15 px title, 13 px note, hairline between rows | `--sel` | several heights and paddings (`apps/desktop/src/renderer/src/styles/app.css:1532`, `apps/desktop/src/renderer/src/styles/app.css:2410`, `apps/desktop/src/renderer/src/styles/app.css:4465`) |
| Setting `.srow` | 12 px above and below, 14 px label at 500, 13 px note, hairline under it | none | 13 px and a 15 px label (`apps/desktop/src/renderer/src/styles/app.css:4865`, `apps/desktop/src/renderer/src/styles/app.css:4878`) |

- The sizes are `proposed`, and the row height depends on decision 1 (36 px with B).
- Hover takes `--hover` and turns the text ink, and in a list the hairlines next to the row disappear (`proposed`, today some rows have no hover, `apps/desktop/src/renderer/src/styles/app.css:318`, `apps/desktop/src/renderer/src/styles/app.css:2799`, and one underlines its title, `apps/desktop/src/renderer/src/styles/app.css:1541`).
- Pressed takes `--sel`, and the focus ring sits inside the row (`proposed` for pressed, `as today` for the ring in the sidebar, `apps/desktop/src/renderer/src/styles/app.css:5288`).
- A navigation row that is off is `--t3` and has no hover (`as today`, `apps/desktop/src/renderer/src/styles/app.css:4965`).
- A setting has one control on the right, and the row itself isn't pressed (`as today`).

## Table

Numbers and text in columns, in an answer or a preview. **Consumer provides** the headers, the rows, and which columns are numbers.

- Text is 14 px with 8 × 12 px of padding. The header is 13 px at 500 in `--t3` over a `--line`, and the rows are divided by `--line-2` (`proposed`). Today there are three versions (`apps/desktop/src/renderer/src/styles/app.css:3430`, `apps/desktop/src/renderer/src/styles/app.css:3573`, `apps/desktop/src/renderer/src/styles/app.css:4306`).
- Numbers align right in tabular figures, and the total row is 600 (`proposed`).

## Avatar

The user's face. **Consumer provides** the picture, or the first letter of the name.

- It is a circle of 24 px in the conversation, 28 in the sidebar and 64 in the profile (`proposed`, #257). Today it is 26 px with the initial (`apps/desktop/src/renderer/src/styles/app.css:632`).
- Without a picture it shows the initial in `--on-taupe` on `--taupe` (`as today`).

## Logo

The mark of Tost Work. **Consumer provides** the size: 20, 24, 28 or 44 px.

- It is a "T" cut out of a rounded ink square, and it keeps its look (`as today`). Only the 22 px one in the welcome card changes size (`proposed`). The rules are in [Foundations](foundations.md#logo).

## File mark

A small page that shows a file's kind. **Consumer provides** the kind (document, spreadsheet, presentation or PDF) and the size.

- It is 32 × 40 px in lists and 48 × 60 px where there is room, as a paper page with a 1 px ring (`proposed`, #230). Today it is 30 × 38, and 34 × 42 on the board (`apps/desktop/src/renderer/src/styles/app.css:2107`, `apps/desktop/src/renderer/src/styles/app.css:2425`).
- Decision 5 is open. With option A the kind shows only in the drawing, in `--t3` (`proposed`, today a spreadsheet has a grid and every other file has lines). Option B adds a 4 px band and a colour: slate, olive, clay and brick (`#4d5f7a`, `#55692f`, `#a0522d`, `#9b2c1f` in light, `#9fb1cc`, `#a9be7e`, `#e0a07c`, `#f0998d` in dark).
- The file's name always stands next to it (`as today`).

## Sheet

The document the user is working on. **Consumer provides** the page or the table to show.

- It is paper with 6 px corners at the top and `--shadow-paper` (`as today`, `apps/desktop/src/renderer/src/styles/app.css:1756`). In dark the token also draws a 1 px `--line` ring (`proposed`).
- It lies directly on the canvas and is the only sheet of paper on the screen (`proposed`, today it sits inside a panel-coloured box, `apps/desktop/src/renderer/src/styles/app.css:1677`).

## Side panel

What belongs to the thing in the middle: a task's files and settings, a preview, a detail on the board. **Consumer provides** groups with a label and their rows.

- Decision 8 is open. With option A it is a flat column 320 px wide, as tall as the window, with a `--line-2` hairline on its left and 20 px of padding (`proposed`).
- With option B it stays a paper card with 16 px corners and a margin, as today (`apps/desktop/src/renderer/src/styles/app.css:1991`). Today its width is 30% of the task, between 200 and 292 px (`apps/desktop/src/renderer/src/styles/app.css:1621`), while the board's panel is already a flat column (`apps/desktop/src/renderer/src/styles/app.css:2768`).
- Its rows are at least 44 px tall, and their actions are small bordered buttons (`proposed`, today plain text that looks like a note, `apps/desktop/src/renderer/src/styles/app.css:2198`).

## Sidebar

The app's navigation. **Consumer provides** the sections, the recent tasks, and the user.

- It is 248 px wide on `--side` with a `--line-2` hairline on the right (`as today`, `apps/desktop/src/renderer/src/styles/app.css:194`). It holds the logo and name, the search, the sections, the recent tasks and the user.
- Every row is a navigation row, so recent tasks are 32 px like the sections (`proposed`, today 30 px, `apps/desktop/src/renderer/src/styles/app.css:372`). The user's row is 40 px (`proposed`, today 38 px).
- A recent task shows its state as a mark on the right (`as today`), and the mark itself is decision 3.

## Top bar and breadcrumb

Where you are, and the actions of the whole screen. **Consumer provides** the path, the state tag and the actions.

- It is 44 px tall (`as today`, `apps/desktop/src/renderer/src/styles/app.css:716`, and 48 px with 1B).
- The path is 14 px: parents are quiet links, and the current page is ink at 500 and is cut when it doesn't fit (`as today`, `apps/desktop/src/renderer/src/styles/app.css:724`).
- On the task screen the state tag and ⋯ sit on the right of this bar (`proposed`).

## Window controls

Minimise, maximise and close on Windows and Linux. **Consumer provides** whether the window is maximised.

- They sit in the top bar on the right, 46 px wide and as tall as the bar, with 10 px glyphs in `--t2` (`proposed`, #280). Today both systems draw their own frame (`apps/desktop/src/main/index.ts:201`).
- Hover takes `--hover`, and Close turns the system's red with a white glyph (`proposed`). The focus ring sits inside.
- On macOS the three buttons stay on the left and are the system's (`as today`, `apps/desktop/src/main/index.ts:203`).

## Tray panel

The small window of the menu bar or tray icon. **Consumer provides** the tasks that wait, those running, and the next job.

- It uses the rows, marks, tags and small buttons of the app, so it has no styles of its own (`proposed`, #293). Today it has its own boxes and rows (`apps/desktop/src/renderer/src/styles/app.css:6813`, `apps/desktop/src/renderer/src/styles/app.css:6842`).
- Waiting tasks come first with a count, then the running ones with the working mark, then the next job (`proposed`). The marks follow decisions 3 and 6, and the drawing of the empty panel follows decision 7.

## Empty state

What a list shows before it has anything. **Consumer provides** a title, one line, and the button that creates the first item.

- On an empty screen it is a 15 px title at 600, a line in `--t2` and a button, aligned left and at most 46 characters wide (`proposed`). Decision 7 says whether a sprig stands next to it.
- Inside a screen that has other content it is one 13 px line in `--t3`, without a box (`proposed`).
- Today there are six looks, two of them with a dashed box (`apps/desktop/src/renderer/src/styles/app.css:2079`, `apps/desktop/src/renderer/src/styles/app.css:4587`, `apps/desktop/src/renderer/src/styles/app.css:2491`, `apps/desktop/src/renderer/src/styles/app.css:2673`, `apps/desktop/src/renderer/src/styles/app.css:334`, `apps/desktop/src/renderer/src/styles/app.css:8177`).

## Progress

Four ways to show that something is going on. **Consumer provides** the words next to it, or the value for a meter.

| Part | Use | Look | Today |
| --- | --- | --- | --- |
| Spinner | a short wait inside a control | 16 px, one turn in 1.2 s | 14 px, 1.6 s (`apps/desktop/src/renderer/src/styles/app.css:541`) |
| Working mark | the AI is working | 22 px, next to 14 px text and a 13 px step in `--t3`, decision 6 | three dots (`apps/desktop/src/renderer/src/styles/app.css:1474`, `apps/desktop/src/renderer/src/styles/app.css:1512`) |
| Skeleton | content that is coming | 10 px bars in `--sel` in the shape of the content | 11 px bars (`apps/desktop/src/renderer/src/styles/app.css:4217`) |
| Meter | a part of a whole | 4 px, ink on `--line` | 4, 6 and 8 px (`apps/desktop/src/renderer/src/styles/app.css:7221`, `apps/desktop/src/renderer/src/styles/app.css:7199`, `apps/desktop/src/renderer/src/styles/research.css:165`) |

- The looks are `proposed`. Every one stands still with reduced motion (`as today` for the first three).
- The words say what is happening, and the mark is never the only sign (`proposed`, because today a running task in the sidebar shows the spinner alone, `apps/desktop/src/renderer/src/components/TaskTag.tsx:73`).

## Not specified yet

These exist in today's app and `system.css` has no rule for them, so they keep today's look until a later round: the collapsed sidebar (`apps/desktop/src/renderer/src/styles/app.css:6926`), citations in an answer (`apps/desktop/src/renderer/src/styles/research.css:249`), mentions (`apps/desktop/src/renderer/src/styles/app.css:3834`), the user's message (`apps/desktop/src/renderer/src/styles/app.css:1638`), the formatting bar over selected text (`apps/desktop/src/renderer/src/styles/app.css:3704`), the box that receives a dropped file, the scrollbar (`apps/desktop/src/renderer/src/styles/app.css:5991`), added and removed text (`apps/desktop/src/renderer/src/styles/app.css:3552`), and the wide dialogs.
