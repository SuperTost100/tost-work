# When the AI asks to replace or delete a file

The AI creates new files without asking. Before replacing an existing file or deleting one, it pauses and asks for your confirmation, except in [a few cases](approve.md#notasked). The task status switches to **needs you**, and the AI waits as long as needed for your decision.

## Replacing a file {#replace}

The prompt names the file and gives you three choices:

- **Replace file**: writes the AI's version over yours. Tost Work saves a backup of the earlier file so you can [restore it](restore.md).
- **Save as new file**: keeps your original file untouched and saves the AI's version under a new name. Pick this when you are unsure, so you keep both.
- **Don't save**: leaves your file unchanged and discards the AI's version.

## Deleting a file {#delete}

- **Move to Trash** (on Windows, **Move to Recycle Bin**): moves the listed files to your system Trash or Recycle Bin, where you can recover them.
- **Keep file**: leaves the files where they are and lets the AI continue the rest of the task.

## Where to reply {#where}

You can decide directly inside the task, from the waiting list below **New task**, or from the right-hand panel of the [Board](board.md). If notifications are enabled, Tost Work alerts you when the window is in the background.

## When the AI does not ask {#notasked}

- **The task created the file during the current turn.** Once the AI finishes its reply, that file counts as yours and later edits require confirmation.
- **You are testing a skill.** A [skill test](trial.md) runs only on copies of your files.
- **A command or script run by the AI modifies the file.** Tost Work checks commands before running them, but a script can still change or delete a file without triggering the confirmation dialog, and such deletions bypass the Trash. When the task ends, affected files appear in the right-hand panel and you can usually [restore the whole folder](restore.md#folder).

Keep independent backups of folders that matter. On Windows, Claude has additional exceptions explained in [What the AI can touch on your computer](touch.md#systems).

File confirmations cannot be disabled; turning on **Ask fewer questions** in Settings does not remove them.

## Read next {#next}

- [Restore a file or folder](restore.md)
- [What the AI can touch on your computer](touch.md)
- [Check what the AI did](review.md)
