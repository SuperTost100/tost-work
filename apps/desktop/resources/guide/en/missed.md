# If the computer is off at a job's time

A job starts only if the computer is on and Tost Work is open, even without its window. If the computer was off or asleep at that time, or Tost Work was closed, you decide what happens next.

## The two options {#choice}

- **Run when it's back on**: the job starts as soon as the computer and Tost Work are up again. If it missed several runs in the meantime, it runs only once.
- **Wait for the next time**: that run doesn't happen. **Last run** says **skipped, computer off**. If no more than five minutes have passed, the job starts all the same.

A job you create starts with **Run when it's back on** chosen. To change it:

1. **Open the job**

   Press it in **Jobs**.

   [Open Jobs](app:jobs)

2. **Go to the step When**

   Choose under **If the computer is off then**.

3. **Press Save**

   It counts from the next time.

## Have it start on time {#ontime}

- Choose a time when the computer is usually on.
- Under **Notifications and startup** turn on **Open Tost Work when you log in**.
- {mac} Leave **Stay in the menu bar when you close the window** on.
- {windows}{linux} Leave **Stay in the notification area when you close the window** on.

[Open Notifications and startup](app:settings-notify)

## If it was skipped for another reason {#other}

- **skipped, waited for you**: the run before was still working or waiting for your answer. Open it: if it asks you something, answer, and if it's working, let it finish. The job starts again from the next time.
- **didn't start**: it couldn't begin, for example because no AI is connected. Rest the pointer on it to read the reason.
- **Skips** and a date, under **Next run**: you pressed **Skip once**, and that run is left out.

To make up for it now, open the job, go to the step **Try it** and press **Save and run once**.

## Read next {#next}

- [Have a job start by itself](jobs.md)
- [A task didn't work](failed.md)
