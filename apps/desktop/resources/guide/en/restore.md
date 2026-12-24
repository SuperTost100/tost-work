# Restore a file or folder

Before the AI replaces an existing file, Tost Work saves a backup copy. Inside a project, it also backs up the whole folder before each message you send. If a change goes wrong, you can roll back a single file or the entire folder.

## Restore one file {#one}

Use this for files that already existed before the AI replaced them, including files created in an earlier turn of the same task. Brand-new files have no previous version: inside a project you can undo them with whole-folder restore below (Quick edit has no whole-folder restore and does not need it, since new files stay in a temporary folder until you save a copy).

1. **Open the task that modified the file**

   Find it in **Recent tasks** or with **Search** (`mod K`).

2. **Locate the file in the right-hand panel**

   Replaced files show **Previous version** under their name.

   ![A replaced file in the task's file list.](figure:filerow)

3. **Click Restore**

   The file reverts to its state before the replacement and the row shows **Restored**. Click **Undo** in the same row to bring back the AI's version.

Restore is disabled while the task is running or waiting for your reply.

## Restore the whole folder {#folder}

This reverts every change the AI made to files after your last message, including moving newly created files to the Trash (the Recycle Bin on Windows).

1. **Click Restore… in the Whole folder row**

   You will find it at the bottom of the task's file list with the label **State before your last message**.

   ![The Whole folder row below the task's files.](figure:folderrow)

2. **Review what will change**

   A summary groups the files into three lists: files that will be restored, AI-created files that will move to the Trash (the Recycle Bin on Windows), and files that will stay as they are (for example, files you edited yourself after the AI finished). Nothing changes until you confirm.

3. **Click Restore folder**

   Your conversation stays intact. If you change your mind, click **Undo** in the same row to put the AI's files back (available until you send a new message).

Both options roll back one step only: a single file to before its last replacement, or the folder to before your last message.

> **Tip:** When the AI asks to replace a file, choosing **Save as new file** keeps both versions. Tost Work backups do not cover every edge case listed below, so keep regular backups of files you cannot afford to lose.

## When restore is not available {#cant}

- **The folder is larger than 2 GB or has too many files.** Tost Work cannot back it up before each message, so the row states that whole-folder restore is unavailable. Single replaced files can still be restored.
- **Disk space is low.** Whole-folder backup is skipped in this case as well, and the row tells you.
- **Another task is running in the same folder.** Wait until that task stops.
- **The file shows No previous version.** A tool or script run by the AI modified the file directly, so Tost Work could not save a copy beforehand.
- {mac}{windows} **The file is stored online only.** OneDrive and iCloud can keep files in the cloud without local content. Tost Work skips them rather than forcing a download, and **Restore folder** leaves them untouched.
- **Previous versions were cleaned up.** By default, Tost Work keeps backups for 90 days and up to 5 GB, never removing versions belonging to tasks that are running, waiting for you, or waiting to be checked. Adjust both limits under **Tasks and files** in Settings.

[Open Tasks and files](app:settings-tasks)

## Other ways to recover {#other}

- Files you approved for deletion are in your computer's Trash (the Recycle Bin on Windows) and can be recovered from there.
- In a [quick edit](quick.md), your original file stays untouched because the AI works on a temporary copy until you click **Save a copy**.
- Skills keep version history too: in **Skills**, look under **Versions** in the right-hand column and click **Restore** on any earlier version.

## Read next {#next}

- [When the AI asks to replace or delete a file](approve.md)
- [Check what the AI did](review.md)
- [Edit a single file with Quick edit](quick.md)
