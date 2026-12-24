# What the AI can touch on your computer

Inside a project, the AI works in that project's folder; outside a project, it works in a temporary folder. Tost Work monitors what the AI does while it runs, though it cannot block everything. Here is what is restricted and what is not.

## What it does without asking {#free}

- Reads files in the folder, your attachments, and active skills.
- Creates new files and edits files it created while that work is still in progress (once it finishes its reply, those files count as yours and later changes ask for confirmation, even in the same task).
- Runs commands, for example to build a Word document or run calculations.
- Searches the web and opens web pages.

## What it asks you first {#asks}

Before replacing an existing file or deleting any file, the AI pauses and waits for your approval, as explained in [When the AI asks to replace or delete a file](approve.md). A program or script the AI runs can still bypass that prompt, as noted below. Any file you allow the AI to delete moves to the Trash (the Recycle Bin on Windows).

## What is blocked {#blocked}

- **Writing outside the folder.** Commands run inside a sandbox, a restricted environment that only allows writes in the task folder and system temporary folders. Claude on Windows is the one exception.
- **Deleting files with a command.** Tost Work blocks the delete commands it recognises, forcing the AI to ask through the confirmation card instead.

## What is not blocked {#open}

- **Reading files elsewhere.** The AI is instructed to read only the folder, attachments, and skills. That is an instruction rather than a hard block, because the sandbox is designed to prevent writing outside the folder. A command could still read another file on your computer.
- **Changing a file through a program.** A program or script that the AI runs can edit or delete a file in the folder without triggering the confirmation card, and in that case a deleted file does not go to the Trash. You can often get it back by [restoring the whole folder](restore.md#folder).
- **Prompt injection from untrusted content.** A document or web page can contain hidden instructions meant to trick the AI. Be cautious with files from people you do not know.

> **Tip:** Keep a backup of important folders, and give each project a folder that contains only the files it needs.

## What differs by operating system {#systems}

For ChatGPT, the write restriction works on Mac, Windows, and Linux. For Claude, it works on Mac and Linux, but not on Windows.

{windows} Anthropic has not yet enabled the sandbox that keeps Claude's commands from writing outside the folder. When Claude edits files directly, it works only in the folder and asks before replacing or deleting a file, but other commands it runs could change files anywhere on your PC without asking. Use ChatGPT for sensitive documents.

{linux} The sandbox requires bubblewrap, and Claude also needs socat. The Debian and Ubuntu package installs them automatically. With the AppImage, if anything is missing, tasks will not start and Tost Work shows the terminal commands to run.

{mac} The sandbox is built into macOS, so you do not need to install anything.

## Read next {#next}

- [When the AI asks to replace or delete a file](approve.md)
- [Restore a file or folder](restore.md)
- [What is sent to the AI](sent.md)
