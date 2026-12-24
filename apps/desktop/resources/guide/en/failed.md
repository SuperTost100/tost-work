# When a task fails

When something stops a task from finishing, its status changes to **failed** and the reason appears at the bottom of the conversation. Any files already created stay untouched, and in most cases you can pick up right where it stopped.

1. **Read the error message**

   The reason usually appears at the bottom of the conversation after **Error** (some causes, such as a conversation that grew too long or a sandbox issue, show their own heading). The most common causes are listed below.

2. **Fix what is missing**

   If **Open Settings** or **Open AI accounts** appears next to the message, click it to jump straight to the right screen.

3. **Send a message to retry**

   Type something like "try again" in the box at the bottom and send it. The AI still has the conversation, so you do not need to start over.

## The most common causes {#reasons}

- **Tost Work cannot reach the AI.** Check your internet connection.
- **Your sign-in expired or you have not signed in yet.** Click **Open Settings**, then click **Sign in** in that AI's row.
- **Your plan hit its usage limit.** See [When your plan reaches its limit](limits.md).
- **The project folder is missing or unresponsive.** See [When a project folder is missing](folder.md).
- **The AI program is out of date.** Click **Open AI accounts**, then click **Update**.
- **The conversation grew too long.** See [below](failed.md#long) for how to continue.
- **The course key is missing.** Paste it again under **AI accounts**.
- {linux} **The sandbox is not ready.** Run the commands shown inside the task in a terminal, then click **Check and retry**.

[Open AI accounts](app:settings-accounts)

## If the conversation is too long {#long}

Tost Work handles long tasks by having the AI [summarise the conversation](window.md#summary) whenever needed. It only stops if even the summary does not fit, which usually happens with a single very large file. Everything done so far stays safe, and you get two options:

- **Continue in a new task** opens a fresh task with your request already in the box. The AI receives the previous messages and the list of files created so far, while the old task remains unchanged. In a very long conversation it receives your first request and the most recent messages, and very long messages have their middle trimmed, so add back anything important that was left out. Then click **Start**.
- **Try again here** summarises the conversation again and continues inside the same task.

If one large file caused the problem, split it into smaller parts or ask the AI to read it section by section.

## If the task is stopped {#stopped}

A task marked **stopped** did not hit an error. If you stopped it yourself, send a message to continue. If it stopped because you closed Tost Work, click **Resume**.

## If it finished but the result is wrong {#wrong}

That is not an app error. Tell the AI what to fix in the message box, or [restore your files](restore.md) and phrase the request differently. Being more specific or switching to **Thorough** often helps.

## If it keeps failing {#still}

Quit the app completely with **Quit Tost Work** and open it again, then retry. If the same error keeps coming back, [report it](report.md).

## Read next {#next}

- [When your plan reaches its limit](limits.md)
- [When a project folder is missing](folder.md)
- [Report a problem](report.md)
