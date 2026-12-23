# The guide's files

The guide of Tost Work has one source, used in three places: the app's Guide page, the AI that answers questions about the app, and tost.one. Each article is a Markdown file that also reads well as plain text, because the AI reads it as it is.

- `index.json`: the groups and their articles, in order, with each title and the words that find it in the search. `section` names the section of the app an article is about, when the user's level may hide that section.
- `it/<id>.md` and `en/<id>.md`: the article in each language. Both have the same headings, steps and figures.

## What an article looks like

```markdown
# Put a file back as it was

The first paragraph says what this is and when you need it.

[Open Skills](app:skills)

## One file {#one}

1. **Open the task that changed the file**

   It's in **Recent tasks**, or you can find it with **Search** (`mod K`).

2. **Find the file in the panel on the right**

   Under the name of a replaced file it says **Earlier version**.

   ![A replaced file, among the task's files.](figure:filerow)

> **Tip:** you don't need to make a copy by hand first.

## When it can't be done {#cant}

- **The folder is larger than 2 GB.** Single files can still be restored.

## Read next {#next}

- [When the AI asks to replace or delete a file](approve.md)
```

## The parts

| Part | How it's written |
|---|---|
| Title | `# ` on the first line, the same words as in `index.json` |
| Heading | `## Words {#id}`. The id is the same in both languages, so links and the app can point to it |
| Step | A numbered item whose first line is bold. Its text, figure and button are indented under it |
| Name on screen | Bold, with the exact words the app shows in that language (`src/shared/i18n.ts`) |
| Key | In backticks, as `src/shared/shortcuts.ts` writes it: `mod K`, `shift enter`. The app shows it for the computer in use |
| Link to an article | `[words](approve.md)` or `[words](restore.md#folder)` |
| Button that opens a place | A link to `app:<place>` alone in its paragraph: `home`, `projects`, `skills`, `jobs`, `board`, `settings-<page>` |
| Figure | `![caption](figure:<name>)` alone in its paragraph. The app draws it from its own parts; the names are in `src/renderer/src/components/GuideFigure.tsx` |
| Tip | A quote that starts with a bold **Tip:**, in Italian **Consiglio:** |
| Only for some computers | A paragraph or an item that starts with `{mac}`, `{windows}` or `{linux}`, or more of them. The others don't see it |
| From a level up | A paragraph or an item that starts with `{intermediate}`, `{advanced}` or `{expert}` |
| Read next | The heading `{#next}` with a list of links, last in the file |

Nothing else of Markdown is used: no tables, HTML or pictures from the web.
