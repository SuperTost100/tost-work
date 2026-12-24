# What the AI can touch on your computer

In a project the AI works in the project's folder, and without a project in a temporary folder. Tost Work checks what it does while it works, but can't prevent everything. Here is what's blocked and what isn't.

## What it does without asking {#free}

- It reads the folder's files, the attachments and the skills.
- It makes new files, and changes the ones it has just made in the same task.
- It runs commands, for example to write a Word document or do a calculation.
- It searches the web and opens pages.

## What it asks you first {#asks}

Before it replaces a file that was already there, or deletes one, it stops and waits for you, as [When the AI asks to replace or delete a file](approve.md) explains. A program the AI runs can do it without asking, as described further down. The files you let it delete go to the Trash (the Recycle Bin on Windows).

## What's blocked {#blocked}

- **Writing outside the folder.** Commands run in a sandbox, a protected space that lets them write only in the task's folder and in the computer's temporary folders. Claude on Windows is the exception.
- **Deleting files with a command.** Tost Work refuses the commands it recognises, and the AI has to go through the card.

## What isn't blocked {#open}

- **Reading elsewhere.** The AI is told to read only the folder, the attachments and the skills. That's an instruction, not a block, because the sandbox is there to stop writing outside. A command could therefore read another file on the computer.
- **Changing a file with a program.** A program or script the AI runs can change or delete a file in the folder without the card appearing, and then the deleted file doesn't go through the Trash. Often you get it back by [putting the folder back as it was](restore.md#folder).
- **Being tricked.** A document or a web page can hold instructions written on purpose for the AI. Be careful with files from people you don't know.

> **Tip:** keep a backup of the folders that matter, and give each project a folder that holds only what it needs.

## What changes from one system to another {#systems}

For ChatGPT the limit on writing holds on Mac, Windows and Linux. For Claude it holds on Mac and Linux, but not on Windows.

{windows} Anthropic hasn't turned on the protection that keeps Claude's commands from writing outside the folder yet. When it edits files itself, Claude works only there and asks before it changes or deletes one. The other commands it runs could change a file without asking, also elsewhere on your PC. For delicate documents, use ChatGPT.

{linux} The sandbox needs bubblewrap, and for Claude socat too. The package for Debian and Ubuntu installs them by itself. With the AppImage, if something is missing tasks don't start and Tost Work shows the commands to run.

{mac} The sandbox is part of the system, so you don't have to install anything.

## Read next {#next}

- [When the AI asks to replace or delete a file](approve.md)
- [Put a file back as it was](restore.md)
- [What is sent to the AI](sent.md)
