# The Tost Work window

The sidebar on the left holds your sections and recent tasks. The center shows the active screen, and an open task adds a right-hand panel with its files and settings.

## The sidebar {#sidebar}

- **Search** (`mod K`) finds tasks by title or request text, projects, and guide articles.
- **New task** (`mod N`) is where you start work with the AI.
- **Projects** lists the folders where the AI works.
- **Skills** stores reusable instructions you have created for recurring work.
- **Jobs** and **Board** appear starting from the Intermediate level (see [Sections you do not see](window.md#levels)).
- **Recent tasks** lists your last eight tasks. Find older ones with **Search**, on their project page, or on the Board.
- At the bottom, your name opens **About you** (context shared with the AI), and the gear icon opens **Settings** (`mod ,`).

Press `mod B` when not typing to collapse the sidebar to a narrow icon rail.

## Status icons next to tasks {#icons}

- Hand: **needs you**, waiting for your reply or permission.
- Spinning ring: **working**.
- Amber dot: **to check**, finished and not yet marked as checked.
- Check mark: **done** and checked.
- Dashed circle: **draft**, saved for later and not started yet.
- Grey square: **stopped**.
- Red warning: **failed**.

## Inside an open task {#task}

The center holds the conversation, file previews, and the input box at the bottom for follow-up messages. Once a reply finishes, its intermediate steps collapse into a single line showing how long it took; click it to expand them again.

From top to bottom, the right-hand panel shows:

- files created or changed, with controls to [restore previous versions](restore.md),
- **Used** files that the AI read as input,
- skills used during the task,
- **Task settings** for project tasks (model, skill, and output folder; [quick edits](switch.md#cant) do not have this section),
- **Report this result** to flag [inappropriate or harmful AI output](report.md#result).

## When a conversation is summarised {#summary}

An AI can only hold a limited conversation in memory. When a long task exceeds that limit, the AI summarises earlier messages and continues from there. A **Conversation summarised to continue** line marks where this happened; click it to see what stayed intact and what was shortened. Your files are not changed.

Every summary drops some detail. If the AI misses an instruction you gave earlier, repeat it in your next message. After the third summary, Tost Work offers **Continue in a new task** once.

{expert} Under **Task settings**, the **Conversation** row shows how full the conversation is and how many times it has been summarised. When the AI is idle, click **Summarise** to shorten it immediately.

## Sections you do not see {#levels}

Your experience level controls which sections appear in the sidebar. **Beginner** includes projects, skills, and quick edits; **Intermediate** and above add **Jobs** and **Board**. In **Level and sections**, you can change your level or turn individual sections on and off without changing your level. Switching levels resets section visibility to the defaults for the new level.

[Open Level and sections](app:settings-level)

## When you close the window {#close}

{mac} Tost Work stays running in the background so active tasks can finish and scheduled jobs start on time.

{windows}{linux} Tost Work stays running while **Stay in the notification area when closing the window** is on in **Notifications and startup**, allowing active tasks to finish and scheduled jobs to run on time. If turned off, closing the window quits the app.

{mac} Click the Tost Work icon in the top menu bar to see tasks needing your attention, running tasks, and upcoming jobs.

{windows} Click the Tost Work icon in the notification area next to the clock to see tasks needing your attention, running tasks, and upcoming jobs.

{linux} Click the Tost Work icon in the notification area to open a menu showing tasks needing your attention and the next scheduled job.

To quit completely, right-click the icon and choose **Quit Tost Work**. If a task is still running, Tost Work warns you first; when you reopen the app, click **Resume** to continue it.

## Keyboard and menus {#keys}

Press `mod /` to open **Keyboard shortcuts** (also available in Settings and the **Help** menu). On keyboards where `/` sits on the 7 key, such as Italian layouts, hold Shift as well.

{windows}{linux} The menu bar is hidden by default; press Alt to reveal it.

## Read next {#next}

- [Your first task](first.md)
- [Create a project from a folder](project.md)
- [Track all tasks on the Board](board.md)
