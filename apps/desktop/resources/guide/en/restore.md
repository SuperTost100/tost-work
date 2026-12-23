# Put a file back as it was

Before the AI replaces one of your files, Tost Work keeps a copy of it, and in a project it copies the whole folder before each message you send. So if you don't like the result you can go back, for one file or for all of them.

## One file {#one}

This is for files that were already there when the AI replaced them, the ones the same task had made in an earlier answer included. A file that has just been made has no earlier version: for that there's the folder's restore, further down.

1. **Open the task that changed the file**

   It's in **Recent tasks**, or you can find it with **Search** (`mod K`).

2. **Find the file in the panel on the right**

   Under the name of a replaced file it says **Earlier version**.

   ![A replaced file, among the task's files.](figure:filerow)

3. **Press Restore**

   The file goes back to how it was before the AI replaced it, and the row says **Restored**. **Undo**, in the same row, puts the AI's version back.

The button is off while the task is working or waiting for your answer.

## The whole folder {#folder}

This takes back everything the AI did to the files after your last message, the files it made included.

1. **Press Restore… in the row The whole folder**

   It's at the end of the task's files, and says **As it was before your last message**.

   ![The folder's row, under the task's files.](figure:folderrow)

2. **Read what will change**

   The card lists the files in three groups: the ones that go back to how they were, the ones that go to the Trash (the Recycle Bin on Windows) because the AI made them, and the ones that stay as they are, for example because you changed them after the AI. Nothing changes until you confirm.

3. **Press Restore the folder**

   The conversation stays. If you change your mind, **Undo** in the same row puts the AI's files back, until you send another message.

Both go back one step only: the file to before it was last replaced, the folder to before your last message.

> **Tip:** when the AI asks to replace one of your files, **Save as new file** keeps both. These copies don't cover every case, listed below, so keep a backup of the files you can't afford to lose.

## When it can't be done {#cant}

- **The folder is larger than 2 GB or has too many files.** Tost Work can't copy it before each message, so the row says it can't be restored. Single replaced files can still be restored.
- **The disk is low on space.** The folder isn't copied in this case either, and the row says so.
- **Another task is working in the same folder.** You can restore it when that task stops.
- **Under the file it says No earlier version.** A program the AI used changed it, and Tost Work couldn't keep a copy.
- {mac}{windows} **The file is only in the cloud.** OneDrive and iCloud can leave a file online without its content on the computer. Tost Work doesn't copy it, because that would download it, and **Restore the folder as it was** leaves it as it is.
- **The earlier versions have been removed.** Tost Work keeps them for 90 days and up to 5 GB of space, and never removes those of a task that is working, waiting for you or still to check. You change the two limits in Settings, under **Tasks and files**.

[Open Tasks and files](app:settings-tasks)

## Other cases {#other}

- A file you let the AI delete is in the computer's Trash (the Recycle Bin on Windows), where you get it back like any other file.
- In a [quick edit](quick.md) your original isn't touched: the AI works on a copy until you press **Save a copy**.
- Skills keep their versions too: in **Skills**, in the column on the right, each one under **Versions** has its own **Restore**, except the one in use.

## Read next {#next}

- [When the AI asks to replace or delete a file](approve.md)
- [Check what the AI did](review.md)
- [Change one file with a quick edit](quick.md)
