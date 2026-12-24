# If the computer is off when a job is due

A scheduled job only runs when your computer is awake and Tost Work is open (even with its window closed). If your computer was off or asleep, or Tost Work was closed, the job follows the rule you chose for missed runs.

## Your two choices {#choice}

- **Run once it is back on**: starts the job as soon as your computer and Tost Work are running again. If several runs were missed, it runs only once.
- **Wait for the next run**: skips the missed run and marks **Last run** as **skipped (computer off)**. If Tost Work opens within five minutes of the scheduled time, the job still runs.

New jobs default to **Run once it is back on**. To change this setting:

1. **Open the job**

   Click it in **Jobs**.

   [Open Jobs](app:jobs)

2. **Go to the When step**

   Pick your option under **If the computer is off**.

3. **Click Save**

   The change applies from the next scheduled run.

## Make sure jobs run on time {#ontime}

- Schedule jobs for times when your computer is normally on.
- Under **Notifications and startup**, turn on **Open Tost Work at login**.
- {mac} Keep **Stay in the menu bar when closing the window** turned on.
- {windows}{linux} Keep **Stay in the notification area when closing the window** turned on.

[Open Notifications and startup](app:settings-notify)

## Other reasons a run was skipped {#other}

- **skipped (previous run waiting)**: the previous run is still active or waiting for your reply. Open it to answer or let it finish; the job resumes on its next scheduled time.
- **failed to start**: the job could not launch (for example, no AI is connected). Hover over the status to see the exact reason.
- **Skipping** followed by a date under **Next run**: you clicked **Skip once** for that run.

To run a missed job immediately, open it, go to the **Test** step, and click **Save and run once**.

## Read next {#next}

- [Schedule a recurring job](jobs.md)
- [When a task fails](failed.md)
