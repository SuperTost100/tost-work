# Connect ChatGPT, Claude or your course key

Tost Work has no AI of its own. It uses the ChatGPT or Claude subscription you already have, or the key a course trainer gives you. One is enough, and you connect it during setup or later in Settings, under **AI accounts**.

[Open AI accounts](app:settings-accounts)

## With a subscription {#plan}

ChatGPT needs a Plus or Pro plan, and Claude needs a Pro or Max plan.

1. **Install the AI's program, if it's missing**

   Tost Work uses ChatGPT through Codex, OpenAI's program, and Claude through Claude Code, Anthropic's program. If the row has **Install Codex** or **Install Claude Code**, press it and wait: it takes a minute or two.

   {windows} Before you install or connect Claude a notice appears, because on Windows Claude isn't limited to the task's folder. Read [what changes from one system to another](touch.md#systems), then press **Continue** or **Cancel**.

2. **Press Sign in**

   OpenAI's or Anthropic's page opens in your browser. If it doesn't, press **Open the sign-in page**.

3. **Finish in the browser**

   If the page gives you a code, paste it in the field that appears in Tost Work and press **Send code**. When it's done, the row says **Connected**.

You sign in inside Tost Work even if you already use Codex or Claude Code on your own.

## With the course key {#key}

1. **Paste the key**

   The field is in the row **API key from your course**. An OpenAI or Anthropic key starts with sk-.

2. **Press Use key**

   The row shows whose key it is and its last four characters. Tost Work keeps it encrypted on this computer.

   {linux} If the computer has no secure storage for keys, Tost Work keeps it only while it's open, and then you have to paste it again.

3. **Check that the program is there**

   An OpenAI key needs Codex, and an Anthropic key needs Claude Code. If that AI's row still has the button to install it, press it. You don't need to sign in with a subscription.

What you do with the key is billed to the account the key belongs to. When the course is over, **Remove** takes it away.

## If you connect more than one {#default}

**Fast**, **Balanced** and **Thorough** use the **Default AI**, which you choose at the bottom of the same page. At first it's the last one you connected. If you picked a specific model for a task, the next ones keep that model until you go back to the three choices. A project can have [its own AI](models.md#project), which its new tasks use instead. To use another AI in a single task or in a project, read [Fast, Balanced or Thorough](models.md).

## When it doesn't work {#cant}

- **The program doesn't install.** The row says why, for example that there's no internet or no space on the disk, and shows a command to install it from Terminal. Afterwards, press **Check again**.
- **The sign-in has expired.** The row says so and shows **Sign in** again.
- **The key isn't accepted.** Check that you copied all of it. Tost Work only looks at its shape: if it has expired or been cancelled, you find out at the first task.
- **You want to remove an account.** Press **Sign out** in its row. The tasks you've already done stay.

## Read next {#next}

- [Your first task](first.md)
- [Fast, Balanced or Thorough](models.md)
- [What is sent to the AI](sent.md)
