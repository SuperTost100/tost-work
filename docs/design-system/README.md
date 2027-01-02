# Tost Work design system

This folder describes how Tost Work looks and behaves: the colours, the type, the sizes and every shared component. This first version is round 1 of issue [#303](https://github.com/SuperTost100/tost-work/issues/303). It records what the app uses today and what is proposed, it decides nothing, and no app code has changed.

- [Foundations](foundations.md) covers principles, colour, type, spacing, sizes, states, motion, icons and the logo.
- [Components](components.md) has one section per component, with its variants, sizes and states.
- [Audit](audit.md) lists what was found in today's stylesheets and on the rendered screens.

## How to read the marks

Every rule is written as it should be, followed by one of two marks.

| Mark | Meaning |
| --- | --- |
| `as today` | The app already does this, so a new screen can rely on it. |
| `proposed` | The rule changes something. The text says what the app does today. |

A rule that depends on an open decision describes option A, which is the recommendation, and names the other options and the decision number next to it. Until Tost answers, those rules are not settled. "Today" always means commit `c80e2526`.

## Where things live

| What | Where |
| --- | --- |
| Today's tokens | `:root` in `apps/desktop/src/renderer/src/styles/app.css`, with the dark values in the two blocks below it |
| Today's component styles | `apps/desktop/src/renderer/src/styles/app.css` and `apps/desktop/src/renderer/src/styles/research.css` |
| Proposed tokens and components | [`mockups/v04-design-system/system.css`](../../mockups/v04-design-system/system.css), which the app doesn't read |
| Clickable reference page | [`mockups/v04-design-system/index.html`](../../mockups/v04-design-system/index.html), in light and dark, Italian and English, with a switch for each decision |
| Approved look | [`mockups/design-spec.md`](../../mockups/design-spec.md) |
| Icons and fonts in the app | `apps/desktop/src/renderer/src/assets/icons/` and `apps/desktop/src/renderer/src/assets/fonts/` |

If these documents and `system.css` disagree about a proposed value, `system.css` is right and the document needs a fix.

## Open decisions

All eight are waiting for Tost, and the recommendation is option A each time.

| No. | Question | Options | Why A is recommended | Issues it serves |
| --- | --- | --- | --- | --- |
| 1 | How tall are the controls? | **A** compact: 28, 32 and 40 px<br>**B** roomy: 28, 36 and 44 px | 32 px is already the most used height, so fewer screens change. | #303 |
| 2 | How round are the corners? | **A** soft: 4, 6, 8, 12 and 16 px<br>**B** squarer: 3, 4, 6 and 10 px, as on tost.one | 8 px is already the radius of most buttons, while B changes almost every control. | #303 |
| 3 | How do you recognise a task that waits for you? | **A** it lies on paper, with an ink tag<br>**B** an amber tint<br>**C** as today | Paper is already how the app shows the things you work on, and amber stays a small mark. | #271, #293 |
| 4 | Who draws the menus? | **A** the app, on every system<br>**B** the app on Windows and Linux, the system on macOS | There is one menu to build and test. The cost is a menu that isn't native on macOS. | #293, #294 |
| 5 | Do file marks get a colour per kind? | **A** the drawing only<br>**B** drawing and colour | The app stays nearly monochrome and the file name already carries the extension. | #230 |
| 6 | Which mark shows that the AI is working? | **A** a sprig that grows<br>**B** three dots, as today<br>**C** a line that draws | It takes up the brand's sprig. It has to be tried at 22 px, its real size, on a real screen first, and C is the fallback. | #46, #302 |
| 7 | Where do the sprigs appear? | **A** only where there is nothing to work on<br>**B** on list screens too<br>**C** installers and About only | A drawing next to a full list distracts, and an empty screen with nothing on it looks like an error. | #169, #223, #279 |
| 8 | How are side panels built? | **A** a flat column<br>**B** a card, as today | It takes one box off the screen and leaves paper to the document. | #229, #271 |

## Proposals that reverse an earlier choice

- **The edge of a field in light.** Today it has the divider colour on purpose, at 1.30:1 on paper, and only "Increase contrast" darkens it (`apps/desktop/src/renderer/src/styles/app.css:40`). The proposal gives everyone a darker edge, at 3.32:1. The rule is in [Foundations](foundations.md#rules).

## Changing the system

1. Look for an existing token or component first. Add a new one only when no existing one does the job, and say in the pull request what was missing.
2. Use tokens in component styles. A literal colour, radius or shadow needs a comment that says why.
3. Give every colour a light and a dark value, and measure its contrast on each surface it is used on. Text needs 4.5:1, or 3:1 from 24 px (from 18.66 px when bold). The edge of a field and the focus ring need 3:1.
4. Define every state of a component: hover, pressed, focus, disabled, and busy, selected or error where they apply.
5. Check the result in light and dark, in Italian and English, and with the keyboard alone.
6. Change the document in the same pull request as the styles, and replace `proposed` with `as today` when the app does what the rule says.
7. When Tost answers a decision, write the answer and its date here, remove the other options from the documents and delete their blocks from `system.css`.

A change that people can see starts with a mockup and a round with Tost, as for any screen.

## What this round doesn't cover

- The tray panel and the toasts were not captured, so what the audit says about them comes from the stylesheet alone.
- The system menu looked white in the dark theme in the captures made on Linux. Nobody has checked this on a real desktop.
- The avatar faces on the reference page are hand-drawn stand-ins, because the avatar package of #257 isn't included there.
- The rendered sizes were measured in the light theme only.
- `system.css` has no rule yet for the parts listed under [Not specified yet](components.md#not-specified-yet).
- The block for forced colours in `system.css` has not been rendered in a browser.
