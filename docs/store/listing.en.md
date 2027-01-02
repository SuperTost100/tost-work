# Store listing: English (United States)

The texts for the **English (United States)** Store listing in Partner Center. Each field is in its own block, ready to paste, with Microsoft's limit next to it ([Store listing info](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info), [additional information](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-additional-information), [screenshots](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images)). All fields are plain text.

The description starts with the two things the policies want first: the programs the app depends on (policy 10.2.4) and the live generative AI (policy 11.16). The keywords leave out other products' names, which policy 10.1.3 forbids.

## Product name

Comes from the package and the reserved name: **Tost Work**.

## Short description

Limit 1,000 characters, and Microsoft advises under 270, because some views show only those. This one is 193.

```text
Work on the documents in your folders with ChatGPT or Claude. Pick a project folder, describe what you need, run deep research for Word or PDF reports, and review every file created or changed.
```

## Description

Limit 10,000 characters. This one is 6,269.

```text
Tost Work needs a ChatGPT or Claude subscription, or an OpenAI or Anthropic API key. It carries out tasks through OpenAI's Codex CLI or Anthropic's Claude Code, which run on your PC. If they aren't installed yet, Tost Work offers to install them with OpenAI's and Anthropic's own installers when you connect your account.

Tost Work uses live generative AI. The answers and files a task produces are written by ChatGPT or Claude while the task runs, and they can contain mistakes, so check them before you use them. If a result is offensive or harmful, "Report this result" under the task lets you report it to OpenAI or Anthropic.

ChatGPT and Claude can already produce Word, Excel, PowerPoint and PDF files, but their tools for working on local files are built for programmers and change often. Tost Work puts that work in a desktop app built around your folders, with file previews, a built-in guide, and confirmations before replacing or deleting an existing file.

WORK IN A PROJECT
A project is a folder you already use, such as client proposals. Write what you need, attach files, and type "@" to point to a file or "/" to pick a skill or action. The AI works in that folder, and it also reads your attachments, your skills and the built-in instructions for Word, Excel, PowerPoint, PDF and email, which live outside the folder. With ChatGPT, the sandbox stops commands from writing outside the folder, though they can still read files elsewhere: the AI is told not to, but nothing blocks it. On Windows, Claude's commands can both read and write elsewhere, and Tost Work warns you before you connect Claude (see Before you start). It saves Word, Excel, PowerPoint and PDF files where they fit, answers in the chat when you asked a question, and lets you switch between Claude and ChatGPT in the middle of a task if both are connected.

RUN DEEP RESEARCH
Click the globe button beside "+" in the message box (or type "/" and pick Deep research) when you need a written report from web sources. The AI first proposes a research plan for you to approve, then reads web pages and writes a Word or PDF report where source numbers link to their sources. Uncertain points are listed below the report. Deep research uses more of your plan than a normal task.

ANSWER ITS QUESTIONS
When the AI needs a decision, it asks up to 16 questions at once, each with ready answers and room for your own, and keeps going once you reply.

CHECK AND RESTORE CHANGES
Every task ends with the files it made or changed, a preview of each one, and a check against what you asked. Before the AI replaces or deletes a file you already had, Tost Work asks and keeps the earlier version so you can restore it with one click. You can also restore the whole project folder to how it was before your last message, moving newly created files to the Recycle Bin, and undo the restore if needed (not available when the folder is over 2 GB, holds too many files, or disk space is low). Deleted files go to the Recycle Bin. These confirmations cover the AI's file edits and the commands Tost Work can read. A script that works out its file names while it runs can change a file without asking, and then Tost Work usually still has a copy, though not always.

EDIT ONE FILE QUICKLY
Drop a file into Quick edit and say what to change. The work happens in a temporary folder, and you choose where to save the result or move the task into a project folder later.

TEACH IT YOUR WAY OF WORKING
Skills are written instructions the AI follows, such as how your company writes quotes. Write them in a formatted editor, import a folder or a .zip file, turn a finished task into a new skill or an update to a similar one, or adapt the built-in instructions for Word, Excel, PowerPoint, PDF and email. Each skill keeps its versions.

SCHEDULE WORK AND TRACK EVERY TASK
Jobs run a request on a schedule, such as a weekly summary of new files. Tost Work stays in the notification area so they run on time, and a run missed while the PC was off happens once when it's back. The Board lists every task by status: what needs you, what's working, what's saved for later and what's done.

CHOOSE HOW MUCH TO SEE AND LEARN OFFLINE
Setup asks how you use AI today, from Beginner to Expert, and shows the sections that fit, and every section can be turned on or off in Settings. Each task shows which model it uses, and you can pick Fast, Balanced, Thorough or a specific model. A built-in guide of 27 short articles works offline from the Help menu or F1, and you can ask the AI inside any task how Tost Work works.

YOUR DATA
Tost Work has no account, no server of its own and no telemetry. Your projects, tasks and settings stay on your PC, and API keys are encrypted with Windows' secure storage. Running a task sends your request, attachments, files the AI reads, skills it follows and your "About you" notes to OpenAI or Anthropic, under their privacy policies and your account settings, and Deep research also opens web pages. "Report a problem" and "Send feedback" open a public GitHub issue in your browser. Tasks count against your plan or your key. Tost Work itself is free and open source (MIT license).

BEFORE YOU START
- Windows 10 version 2004 or later, or Windows 11, on a 64-bit Intel or AMD PC.
- An internet connection while a task runs (the built-in guide works offline).
- With ChatGPT, the sandbox stops commands from writing outside the task's folder, though they can still read files elsewhere on your PC. On Windows, Claude Code has no command sandbox yet, so its commands can both read and write elsewhere, and Tost Work warns you before you connect Claude.

UNINSTALLING
Uninstalling Tost Work leaves its data folder, %APPDATA%\Tost Work, your skills in Documents\Tost Work if you created any, and Codex or Claude Code if Tost Work installed them. To remove everything, sign out in Settings first, uninstall the app, then delete those folders and uninstall Codex or Claude Code as OpenAI or Anthropic describe.

Tost Work is in Italian and English, with light and dark themes. It's an alpha version, so expect some bugs and changes from one release to the next.

Tost Work isn't made or endorsed by OpenAI or Anthropic. ChatGPT, Codex, Claude and Claude Code are trademarks of their owners.
```

## What's new in this version

Limit 1,500 characters. **Leave it empty for the first submission**: Microsoft says "If this is the first time you're submitting your app, leave this field blank." Use this text, updated, from the second submission on (ready for 0.3.0-alpha). This one is 812.

```text
What's new in 0.3.0 alpha:
- Deep research: click the globe button beside "+" to start a research plan, approve it, and get a Word or PDF report where source numbers link to their sources, with uncertain points listed below.
- Built-in guide: 27 short offline articles under the Help menu (or F1), plus you can ask the AI inside any task how Tost Work works.
- Restore the whole folder: roll a project folder back to how it was before your last message, with undo.
- Create a skill from a finished task: turn a completed task and your corrections into a reusable skill.
- Switch between Claude and ChatGPT mid-task if both are connected, use "/" for skills and actions and "@" for files, and move a Quick edit into a project.

Tost Work is still in alpha: please report problems from Settings > Report a problem.
```

## Product features

Up to 20, at most 200 characters each. Partner Center adds the bullets.

```text
Work in a project folder you choose, with Word, Excel, PowerPoint and PDF files you can open
Deep research: approve a plan and get a Word or PDF report with linked sources and uncertain points listed below
Up to 16 questions at once with ready answers when the AI needs a decision
A preview of every file a task made or changed, and a check against what you asked
Asks before the AI replaces or deletes an existing file and keeps the earlier version (some scripts that work out file names while running can skip this)
Restore one file or the whole project folder to before your last message, with undo
Quick edit: drop one file, work in a temporary folder, and save it or move it into a project
Skills: write instructions, import a folder or .zip, create one from a finished task, or adapt built-in Office and email instructions
Switch between Claude and ChatGPT in the middle of a task when both are connected
Type "/" to pick a skill or action and "@" to reference a file in the project
Built-in guide of 27 short offline articles, plus ask the AI how Tost Work works
Scheduled jobs, such as a weekly summary, and a Board listing every task by status
Levels from Beginner to Expert, with Fast, Balanced, Thorough or a specific model
Uses your ChatGPT or Claude subscription, or an OpenAI or Anthropic API key
Report an AI result to OpenAI or Anthropic directly from the task
Italian and English, light and dark themes, no account and no telemetry
```

## Screenshots

Upload under **Desktop**, in this order, from `screenshots/en/`. Each is 1440 × 900 PNG (minimum 1366 × 768, at most 10, captions up to 200 characters). They were taken on Linux with the app's sample data, so the window has no Windows title bar.

| File | Caption |
| --- | --- |
| `01-home.png` | Home: describe what you need, choose a project folder, and see tasks waiting for you. |
| `02-task-working.png` | A task in progress: follow each step and see which files the AI reads and writes. |
| `03-task-question.png` | When the AI needs a decision, it asks with ready answers and space for your own. |
| `04-task-done.png` | A finished task: created files, inline previews, and a check against your request. |
| `05-replace-file.png` | Before replacing an existing file, Tost Work asks first and keeps the earlier version. |
| `06-skills.png` | Skills: your reusable rules alongside the built-in instructions for Office files and email. |

## Keywords

Up to 7 keywords, at most 40 characters each and 21 words in all. These are 7 keywords and 10 words.

```text
AI assistant
documents
spreadsheets
presentations
office work
proposals
research reports
```

They leave out Word, Excel and PowerPoint as well as ChatGPT and Claude: policy 10.1.3 forbids "other product titles unless those products are also published by you".

## Copyright and trademark info

Limit 200 characters. This one is 146.

```text
© 2026 Tommaso Barbera. Not affiliated with OpenAI or Anthropic. ChatGPT, Codex, Claude and Claude Code are trademarks of their respective owners.
```

## Additional license terms

Up to 10,000 characters, or a single URL, which the Store shows as a link. Empty means the Store's Standard Application License Terms apply alone. **Tost to confirm.**

```text
https://github.com/SuperTost100/tost-work/blob/main/legal/terms.en.md
```

## Developed by

Limit 255 characters. It's optional, and the listing shows the publisher name, "Tost", in any case. **Tost to confirm.**

```text
Tommaso Barbera
```
