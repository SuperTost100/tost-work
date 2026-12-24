# Connect ChatGPT, Claude, or a course key

Tost Work has no built-in AI. It runs on your existing ChatGPT or Claude subscription, or on an API key provided by a course trainer. One account is enough, and you can connect it during setup or later under **AI accounts** in Settings.

[Open AI accounts](app:settings-accounts)

## With a subscription {#plan}

ChatGPT requires a Plus or Pro plan, and Claude requires a Pro or Max plan.

1. **Install the AI tool if needed**

   Tost Work runs ChatGPT through Codex (OpenAI's tool) and Claude through Claude Code (Anthropic's tool). If you see **Install Codex** or **Install Claude Code**, click it and wait one or two minutes.

   {windows} Before installing or connecting Claude, a notice explains that Claude on Windows is not restricted to the task folder. Read [what differs by operating system](touch.md#systems), then click **Continue** or **Cancel**.

2. **Click Sign in**

   Your browser opens the OpenAI or Anthropic sign-in page. If it does not open automatically, click **Open sign-in page**.

3. **Finish in the browser**

   If the page gives you a code, paste it into Tost Work and click **Submit code**. Once sign-in succeeds, the row shows **Connected**.

You must sign in inside Tost Work even if you already use Codex or Claude Code outside the app.

## With a course API key {#key}

1. **Paste the key**

   Find the **Course API key** row and paste your OpenAI or Anthropic key (it starts with sk-).

2. **Click Use key**

   The row confirms the provider and the last four characters of the key. Tost Work stores it encrypted on your computer.

   {linux} If your system has no secure key storage, Tost Work keeps the key only while the app stays open, so you will need to paste it again next time.

3. **Check that the AI tool is installed**

   An OpenAI key requires Codex, and an Anthropic key requires Claude Code. If the install button still appears in the ChatGPT or Claude subscription row, click it. You do not need to sign in with a subscription.

Usage with a course key is billed to the account that owns the key. When the course ends, click **Remove** to delete it from Tost Work.

## If you connect more than one {#default}

**Fast**, **Balanced**, and **Thorough** use the **Default AI** selected at the bottom of the page, which starts as the last account you connected. If you select a specific model for a task, new tasks keep using that model until you switch back to the three choices. A project can also set [its own AI](models.md#project), which overrides the default for new tasks in that project. For details, see [Fast, Balanced, or Thorough](models.md).

## When something goes wrong {#cant}

- **Installation fails.** The row explains why (for example, no internet connection or not enough free disk space) and shows a Terminal command to install it manually. Once done, click **Check again**.
- **Your sign-in expired.** The row tells you and displays **Sign in** again.
- **The key is rejected.** Make sure you copied the whole key. Tost Work only validates the format; an expired or revoked key is detected when you run your first task.
- **You want to disconnect an account.** Click **Sign out** in its row. Your existing tasks remain untouched.

## Read next {#next}

- [Your first task](first.md)
- [Fast, Balanced, or Thorough](models.md)
- [What is sent to the AI](sent.md)
