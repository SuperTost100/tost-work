# Schedule a recurring job

A job runs a task automatically on a schedule, such as every Monday morning or on the 1st of each month. Tost Work starts it on time and saves the results in your project folder.

[Open Jobs](app:jobs)

1. **Click New job**

   You will find it at the top right of **Jobs**. You need at least one project first, because every job runs inside a project folder. Click **Next** to move through the steps.

2. **What**

   Name the job, select the project, and write the instructions under **What to do each time** just like a normal task. Be specific, since you will usually not be watching when it runs.

3. **When**

   Pick daily, weekdays (Monday to Friday), weekly, or monthly, and set the time. Choose what happens if your computer is off at that hour: run once it is back on, or wait for the next scheduled run.

4. **Result**

   Choose the output folder. By default each run saves new files with the date in the file name so earlier files stay as they are, unless your request in **What to do each time** specifies a different naming scheme or asks to update the same file.

5. **Test**

   Click **Save and run once** to test the job right now without changing its schedule. The test run appears in **Recent tasks** like any other task. Finish with **Save job**.

> **Tip:** scheduled jobs only start while Tost Work is running. Turn on automatic startup under **Notifications and startup** in Settings so jobs run reliably.

## Edit, skip, or pause a job {#manage}

- Click any job in the list to edit or delete it. Deleting a job keeps all tasks it already ran.
- **Skip once** skips only the next scheduled run.
- The switch on the right pauses the job until you turn it back on.
- **Last run** shows the latest outcome; click it to open that task.

## Good to know {#limits}

- **A job can pause and wait for you.** It asks a question only when it cannot continue without your answer, or asks for confirmation before [replacing or deleting an existing file](approve.md) (with [a few exceptions](approve.md#notasked)). While a run is waiting for you, subsequent scheduled runs are skipped.
- **It uses the project's AI.** If the project follows the app default, jobs run on **Balanced** with your [default AI](connect.md#default).
- **Day 31** automatically runs on the last day of shorter months.
- **Jobs is missing from the sidebar.** It appears starting at **Intermediate**, or you can [turn on just this section](window.md#levels).

## Read next {#next}

- [If the computer is off when a job is due](missed.md)
- [Create a skill](skill.md)
