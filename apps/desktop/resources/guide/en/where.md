# Where the AI saves files

In a project, new files are saved directly inside the project folder, so there is nothing to download. Outside a project, files stay in a temporary folder until you save a copy.

## Inside a project {#project}

If the project folder already contains a subfolder for that client or topic, the AI saves the file there; otherwise it saves at the top level. To specify an exact destination, write it in your request (for example, "save it in Quotes as quote Alpi Logistica"). The destination must be inside the project folder.

1. **Find the file in the right-hand panel**

   New files appear under **Created by this task**. Click one to preview it.

2. **Open the file or locate it on disk**

   Above the preview, click **Open** to launch its default app or **Show in folder** to reveal it in your file manager. Press `shift mod R` to reveal the task's latest file from the keyboard.

At the bottom of the panel, **Saves to** shows the folder used by the task.

## Outside a project {#noproject}

Click **Save a copy** to export the result to any folder on your computer. See [Edit a single file with Quick edit](quick.md) for the full flow.

## In a scheduled job {#job}

Files are saved in the project folder, or in the subfolder chosen during the **Result** step. By default the date is added to the file name, unless **What to do each time** asks for different names or to update the same file. See [Schedule a recurring job](jobs.md) for details.

## Which file formats the AI creates {#kinds}

By default, the AI creates Word documents, Excel spreadsheets, and PowerPoint presentations, and produces a PDF when you ask for one. If you only ask a question or want help sorting out ideas, it replies in the conversation without creating a file.

## When a file is missing or cannot be previewed {#cant}

- **No file was created.** The AI replied in the conversation. Write "put this in a Word document" to get a file.
- **No preview is available yet.** Some formats, such as PowerPoint, do not have an inline preview yet. Click **Open**.
- **The preview looks cut off.** Previews show the first 200 rows of the first sheet for Excel files and the first 20 pages for PDFs. The file itself is complete; click **Open** to view all of it.
- **The file is too large to preview.** The preview size limit is around 25 MB.
- **The file cannot be found.** Someone moved, renamed, or deleted it after the task finished.
- **Open shows the folder instead.** Tost Work never executes programs or scripts directly; it opens their folder instead.

## Read next {#next}

- [Check what the AI did](review.md)
- [Restore a file or folder](restore.md)
- [When a project folder is missing](folder.md)
