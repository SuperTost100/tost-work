# Set instructions for a project

Project instructions tell the AI what always applies inside a project: who the client is, which language and tone to use, and which rules to follow. The AI reads them at the start of every task so you do not have to repeat them.

1. **Open the project**

   Select it in **Projects**.

   [Open Projects](app:projects)

2. **Click Edit in the Instructions row**

   It is the first row in the right-hand column.

3. **Write your rules**

   Keep them short, one per line. For example: "The client is Alpi Logistica. Write in English with a formal tone. Always quote prices excluding VAT. Name the source document for every figure."

4. **Click Save**

   The instructions apply to every new task in the project. In an already started task, the AI receives the updated instructions with your next message.

## What to include and what to leave out {#what}

Include rules that apply to the whole project: client details, language, tone, file naming conventions, and recurring checks. Put one-off details in the task request instead. Never put passwords or access codes here, because instructions are [sent to the AI](sent.md) with every task.

## Instructions, skills, or About you {#which}

- Project instructions apply to every task in one specific project.
- A [skill](skill.md) defines how to do a recurring type of work (such as a quote) across all projects.
- **About you** holds details that always apply to you and your work; click your name at the bottom of the sidebar to open it.

{advanced} If the project folder contains a CLAUDE.md or AGENTS.md file, the AI reads it as well (up to 32 KB per file).

## Limits {#limits}

Instructions cannot bypass confirmations before [replacing or deleting files](approve.md) and do not widen what the AI may touch (though on Windows Claude's commands are not confined to the project folder: see [what differs by operating system](touch.md#systems)). The AI can also overlook a rule; if that happens, point it out in a follow-up message.

## Read next {#next}

- [Create a skill](skill.md)
- [Fast, Balanced, or Thorough](models.md)
- [Create a project from a folder](project.md)
