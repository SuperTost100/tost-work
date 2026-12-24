# Switch AI during a task

Once a task has started, you can switch between ChatGPT and Claude, or simply change the model. This is useful when your plan hits its usage limit or when you want a second attempt from the other AI.

1. **Open the model menu**

   In the right-hand panel, the first row under **Task settings** shows the current AI and model. Click **Change**.

2. **Pick the new option**

   **Fast**, **Balanced**, and **Thorough** stay on the AI currently handling the task. To switch to the other AI, click **Choose model…** and select one of its models.

3. **Send a message**

   The switch takes effect from that message onward, and until then the row shows **applies from your next message**. A divider appears in the conversation to mark where the new AI takes over.

## What the new AI can see {#knows}

The new AI receives the conversation messages written so far (both yours and the previous AI's) and can read the files in the folder. It does not see the internal steps the first AI took, such as web pages it visited. In a very long conversation it receives your first message and the most recent ones, and a multi-page message (including the first) has its middle trimmed even in a short conversation. In either case, repeat any crucial details in your next message.

Switching also means the second company receives what was written in the task. If the conversation contains confidential information, read [What is sent to the AI](sent.md) first.

## When it cannot be done {#cant}

- **The other AI is missing from the list.** It is not connected yet: [connect it](connect.md) and open the menu again.
- **The task is a Quick edit.** Quick edit does not have this row. [Move it to a project](quick.md#move) first, then switch.
- **The AI is currently running.** You can pick the new model right away, and it will apply from your next message.
- **A confirmation card is waiting.** When you approve or decline replacing or deleting a file, the AI that asked completes that step.

To change the AI used for all new tasks, see [Fast, Balanced, or Thorough](models.md#default).

## Read next {#next}

- [Fast, Balanced, or Thorough](models.md)
- [When your plan reaches its limit](limits.md)
- [What is sent to the AI](sent.md)
