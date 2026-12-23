# Give a project its instructions

Instructions are what the AI should know every time it works in a project: who the client is, which language to write in, which rules to follow. It reads them at the start of every task, so you don't repeat them in each request.

1. **Open the project**

   It's in **Projects**.

   [Open Projects](app:projects)

2. **Press Edit in the row Instructions**

   It's the first row in the column on the right.

3. **Write the rules**

   Short sentences work best, one per line. For example: "The client is Alpi Logistica. Write in English and keep a formal tone. Prices are always without VAT. Name the document you take a figure from."

4. **Press Save**

   They apply to the tasks you start from then on. In one that has already started, the AI gets them with your next message.

## What to put in and what to leave out {#what}

Put in what holds for the whole project: the client, the language and the tone, how to name files, what to always check. What you need only once goes in the request. Don't write passwords or codes there, because the instructions are [sent to the AI](sent.md) with every task.

## Instructions, skills or About you {#which}

- Instructions apply to one project, for any work.
- A [skill](skill.md) explains how to do a kind of work, such as a quote, and applies in every project.
- In **About you** you write what always holds, about you and how you work. It opens from your name, at the bottom of the sidebar.

{advanced} If the project's folder has a CLAUDE.md or AGENTS.md file, the AI reads that too, up to 32 KB per file.

## What they can't do {#limits}

Instructions don't remove the confirmations before [a file is replaced or deleted](approve.md), and they don't make the AI work outside the project's folder. The AI can also miss one: if it does, say so in the box and ask it to correct the work.

## Read next {#next}

- [Make a skill](skill.md)
- [Fast, Balanced or Thorough](models.md)
- [Make a project from a folder](project.md)
