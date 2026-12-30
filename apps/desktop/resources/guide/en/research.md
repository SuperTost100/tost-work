# Run deep research

Deep research has the AI search the web from multiple angles, open and read the pages it finds, and produce a written report with numbered sources. Use it when a quick answer is not enough, such as comparing suppliers or checking which business grants you qualify for.

## Start a research request {#ask}

1. **Click the globe button beside +**

   In the text box of **New task**, a project, or an existing task, click the globe button beside **+** (or type `/` and select **Deep research…**). The button stays pressed while deep research is on, and clicking it again turns it off. Once a plan is open, the button stays locked and you use **Cancel** below the plan instead. Inside a task, the button is greyed out while the AI is working and is not shown if the task already has a finished research.

   [Open New task](app:home)

2. **Describe what you need to find out**

   Include the goal, location, and timeframe so the AI focuses on relevant sources. Then click **Prepare research plan**.

3. **Answer follow-up questions if asked**

   The AI asks only for details it cannot infer from your request, then builds the plan.

## Review the plan {#plan}

Nothing is searched until you click **Start research**. Review the **Research plan** first and adjust it directly on the card or by describing changes in the box below:

- **Research questions** lists what the AI will investigate. You can edit, remove, or add questions (up to ten).
- **Sources to search** controls whether the AI searches the web, your files, or both.
- **Depth** sets the maximum number of sources kept: up to 10 for **Quick**, 25 for **Normal**, and 50 for **Thorough**.
- **Report** lets you pick a Word document or a PDF.

Below the options, the card shows how much of your plan's 5-hour limit (or the weekly limit, when Claude reports only that one) is used right now across everything you do with that AI, including other apps and tasks, when it resets, how many other tasks are using it, and an estimate for this research based on your past runs at that depth or on our measurements for that plan. When neither is available, no estimate is shown. If what is left may not be enough, the card warns you. The plan stays saved even if you close Tost Work, so you can start later.

## Follow progress {#follow}

The AI works through one question at a time, and Tost Work sends it back if a question has had too few searches, pages, or sources for the chosen depth. Under each question you see how many sources were kept and how many pages were read, while numbered sources appear in the right-hand panel and the card tracks live plan usage. Deep research can take a long time, and you can switch to other tasks meanwhile. At the **Normal** and **Thorough** depths, once the report is written, Tost Work sends the AI back to read it as the person who asked, look up what is missing, and work out the total cost when the question is about money (using typical values it names when it does not know yours). The report appears as finished only after the AI updates it, while **Quick** skips this step.

If you click **Stop**, everything collected so far is kept. You can then click **Write report with findings so far** or **Resume research**.

## Read and verify the report {#read}

Tost Work appends the numbered source list at the end of the report itself, with a link for each source. Click any inline number in the preview to read the excerpt and open the original page. Tost Work opens each cited web page itself to check every excerpt word for word: a small tick in the source list means all excerpts kept from that source were found, while if even one could not be checked (for example in a scanned PDF, a complex table layout, or a page behind a login), there is no tick and opening the source shows which one. Below the report, check the warnings before relying on the conclusions:

- **Uncertain or conflicting** lists points where sources disagree or where only one source was found.
- **Excerpt not found on the page** flags sources whose excerpt was not found word for word on the page, either because the page changed or the AI reworded it.
- **Not verified as opened** marks sources that Tost Work has no record of the AI opening. Check those pages directly.
- **Citation numbers without a matching source** lists numbers in the report that point to no source in this research or to a discarded one.
- **Discarded** lists pages where the AI reported instructions aimed at it. The AI is told not to follow them and not to use those pages as sources, and clicking one shows what it contained.

Under a finished report, **Use the report for** offers ready-made follow-ups: **An update** (available once the report is a day old), **Excel with the figures**, and **Slides**. Clicking one places a draft request in the message box for you to edit and send, and nothing is sent on its own.

> **Tip:** Even with verified excerpts, the AI can misread a source. Whenever a decision depends on a number or deadline, open the original page and verify it.

## If research stops early {#stops}

- **Your plan hit its usage limit.** Everything found so far stays saved. You can let research resume automatically once the limit resets (while Tost Work stays open), or continue immediately with your other connected AI.
- **No internet connection.** Research pauses and resumes automatically once you are back online.
- **No sources found.** No report is written. Click **Search more broadly** to try again with wider queries.

## Limits {#limits}

- **Read-only on the web.** The AI never fills in forms or signs in, so it cannot view pages behind a login. The terms it searches for go to the search engine, and opening a page sends a request to that site.
- **Your files stay untouched.** While researching, the AI only reads your files and saves its output to new files.
- **One research run per task.** After the report is done, you can ask follow-up questions in the box. To research a new topic, open a new task.

## Read next {#next}

- [When your plan reaches its limit](limits.md)
- [Check what the AI did](review.md)
- [What is sent to the AI](sent.md)
