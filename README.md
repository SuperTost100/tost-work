<p align="center">
  <img src="apps/desktop/build/icon.png" width="80" height="80" alt="">
</p>

<h1 align="center">Tost Work</h1>

<p align="center">
  A free desktop app for working on your documents with ChatGPT or Claude.<br>
  Pick a folder, describe what you need, and review every file created or changed.
</p>

<p align="center">
  <a href="https://github.com/SuperTost100/tost-work/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/SuperTost100/tost-work?include_prereleases&label=release&color=9c8b73"></a>
  <a href="https://github.com/SuperTost100/tost-work/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/SuperTost100/tost-work/ci.yml?branch=main&label=checks"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-9c8b73"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img alt="Tost Work's Home screen: &quot;Good afternoon, Giulia. Which file is next?&quot; over an empty task box for the Studio Bianchi project set to Balanced, with six recent tasks in the sidebar, such as a proposal for Alpi Logistica and a quote for Ferrari &amp; Figli." src="docs/screenshots/home-light.png">
</picture>

## What it does and what it needs

ChatGPT and Claude can already produce Word, Excel, PowerPoint and PDF files, but their tools for working on local files are built for programmers and change often. Tost Work puts that work in a desktop app built around your own folders, with file previews, a built-in guide, and confirmations before replacing or deleting an existing file.

Tost Work is free and open source, with no account, server or telemetry of its own. It runs the official Codex CLI or Claude Code on your computer using your ChatGPT or Claude subscription, or an OpenAI or Anthropic API key, so tasks count against your plan or key. The app runs on Mac, Windows and Linux in Italian and English, with light and dark themes.

## What you can do

**Work in a project folder.** Pick an existing folder, say what you need, and point to files with `@`. The AI makes Word, Excel, PowerPoint and PDF files, asks up to 16 questions with ready answers, and lets you switch between Claude and ChatGPT mid-task if both are connected.

**Run deep research.** Click the globe button beside `+` to start. The AI proposes a plan you approve first, reads web pages and writes a Word or PDF report where source numbers link to their sources, with uncertain points below. It uses more of your plan than a normal task.

**Check and restore changes.** Every task previews the files made or changed and checks them against your request. Tost Work asks before the AI replaces or deletes an existing file (see [Limits](#limits)), sends deleted files to Trash, and restores one file or the whole folder, with undo.

**Save rules as skills.** Write instructions by hand, import a folder or `.zip`, turn a finished task into a skill, or adapt the built-in instructions for Word, Excel, PowerPoint, PDF and email. Each skill keeps its versions, and you can pick one with `/`.

**Quick edits, jobs and a board.** Drop one file into Quick edit to work in a temporary folder, then save it or move it into a project. Jobs run scheduled requests and catch up once after the computer was off, and the Board lists every task by status.

**Pick your level and read the guide.** Setup shows the sections that fit, from Beginner to Expert, and each task offers Fast, Balanced, Thorough or a specific model. A built-in guide of 27 short articles works offline, and you can ask the AI about the app itself.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/task-dark.png">
        <img alt="The finished task &quot;Write a proposal for Alpi Logistica from Monday's call notes&quot;: the answer, a preview of Prices.xlsx with a total of 9450 euro, the &quot;Check against your request&quot; list, and a side panel with Proposal.docx, Prices.xlsx, a Restore button for the whole folder, and the Balanced model." src="docs/screenshots/task-light.png">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/research-dark.png">
        <img alt="The finished deep research task &quot;Compare electric and diesel vans for our deliveries&quot;: an answer with numbered sources, &quot;questions answered 5 of 5&quot;, a preview of Electric vans.docx with source numbers next to sample figures, and a side panel listing seven sources and one discarded source." src="docs/screenshots/research-light.png">
      </picture>
    </td>
  </tr>
  <tr>
    <td>A finished task: the files it made, a preview, and a check against what you asked.</td>
    <td>Deep research: the report it wrote, numbered sources in the text, and every source it read.</td>
  </tr>
</table>

## Install

Download the file for your computer from the [releases page](https://github.com/SuperTost100/tost-work/releases). Versions that end in `-alpha` are the alphas, and versions that end in `-dev` are test builds.

| Computer                                | File                              |
| --------------------------------------- | --------------------------------- |
| Mac with Apple silicon (M1 and later)   | `Tost.Work-<version>-arm64.dmg`   |
| Mac with Intel                          | `Tost.Work-<version>-x64.dmg`     |
| Windows (64-bit Intel or AMD)           | `Tost.Work.Setup.<version>.exe`   |
| Debian or Ubuntu (64-bit Intel or AMD)  | `tost-work_<version>_amd64.deb`   |
| Other Linux (64-bit Intel or AMD)       | `Tost.Work-<version>.AppImage`    |

- **Mac:** open the `.dmg` and drag Tost Work to Applications. The app is signed with an Apple Developer ID and notarized by Apple, so it opens like any other app.
- **Windows:** run the installer. It isn't signed yet, so Windows SmartScreen warns about an unknown publisher: choose More info, then Run anyway. On Windows 11 with Smart App Control turned on, Windows blocks unsigned installers with no Run anyway option, so the app can't be installed there until it's signed ([#148](https://github.com/SuperTost100/tost-work/issues/148)).
- **Debian and Ubuntu:** install the package with `sudo apt install ./tost-work_*_amd64.deb`. It also adds Tost Work's apt source, so new versions arrive with the system's updates. The AIs' sandbox needs `bubblewrap` and `socat`, and apt installs them with the package.
- **Other Linux:** make the file executable (`chmod +x Tost.Work-*.AppImage`) and open it. AppImages need FUSE 2, which Ubuntu 24.04 and later don't install by default: `sudo apt install libfuse2t64`. The AIs run their commands in a sandbox that needs `bubblewrap`, and `socat` for Claude Code. When something is missing, the app shows the commands to install it.

Tost Work downloads new versions by itself and asks you to restart when one is ready, and Settings > Updates and reset shows your version and checks for a new one. The `.deb` package updates through apt instead. Versions before 0.1.3-dev, 0.1.0-alpha included, don't update themselves, so download the new file from the releases page once ([#149](https://github.com/SuperTost100/tost-work/issues/149)).

### First launch

Setup takes a few steps:

1. Your name, a few words about your work, and the language.
2. How you use AI today, which picks the sections you see.
3. An AI account: ChatGPT, Claude, or an API key. If Codex or Claude Code isn't installed, one button installs it with OpenAI's or Anthropic's own installer, and you sign in on their page.
4. Your first project folder, and whether Tost Work may send notifications.

## Your data

Everything Tost Work stores stays on your computer, in `~/Library/Application Support/Tost Work` on Mac, `%APPDATA%\Tost Work` on Windows, and `~/.config/Tost Work` on Linux. Your skills live in `Documents/Tost Work/Skills`, and API keys are encrypted with the system's secure storage.

These actions send something off your computer:

- **Running a task** sends your request, attachments, the files the AI reads in the project folder, project instructions, active skill names and any skills or built-in instructions it follows, and your "About you" notes to OpenAI or Anthropic through Codex CLI or Claude Code. In Deep research, the AI also opens web pages. OpenAI's or Anthropic's privacy policy and your account settings apply.
- **Installing Codex or Claude Code** downloads them from OpenAI or Anthropic with their own installers.
- **Checking for updates** contacts GitHub to check for and download new releases (copies installed from the Microsoft Store or through `apt` update through those services instead).
- **Report a problem and Send feedback** open a public GitHub issue form in your browser.
- **Report this result** reports an AI answer to OpenAI or Anthropic, not to Tost Work: with a ChatGPT account it sends the report directly, while with Claude or an API key it opens a pre-written email or the provider's form for you to send.

Tost Work itself has no telemetry. The full list is in the [privacy notice](legal/privacy.en.md), and the [terms of use](legal/terms.en.md) cover the rest. Security problems go through [SECURITY.md](SECURITY.md).

### Limits

- Confirmations before replacing or deleting an existing file cover the AI's direct file edits and the commands Tost Work can read, while a script that works out its file names as it runs can change a file without asking (a copy is usually still kept, though not always).
- Restoring the whole folder is not available if the folder is over 2 GB, holds too many files, or disk space is low.
- With ChatGPT on every system and Claude on Mac and Linux, the sandbox stops commands from writing outside the project folder, though they can still read files elsewhere: the AI is told not to, but nothing blocks it. On Windows, Claude's commands can both read and write elsewhere, and the app warns you before you connect Claude.
- Tost Work is still in alpha, so expect some bugs.

## Build from source

You need Node 24 and pnpm (the version is pinned in `package.json`). Each platform's app is built on that platform, and `.github/workflows/package.yml` builds all three.

```bash
git clone https://github.com/SuperTost100/tost-work.git
cd tost-work
pnpm install
pnpm dev                          # opens the app with live reload; the first run downloads Electron
```

`TOST_WORK_ENGINE=fake pnpm dev` replays scripted tasks instead of running an AI, to try the interface without an account. The checks CI runs on every pull request:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to send a change.

## Documentation

| Read this                               | To learn                                       |
| --------------------------------------- | ---------------------------------------------- |
| [Scope and decisions](docs/v1-scope.md) | What each version contains, and why            |
| [Stack](docs/stack.md)                  | How the app is built, and on which libraries   |
| [Design spec](mockups/design-spec.md)   | The look: colors, type, spacing and components |

## License

Tost Work is released under the [MIT license](LICENSE). The licenses of the fonts, icons and libraries it includes are listed in the app, under Settings > About > Credits and licences.
