# Privacy notice

Last updated: 30 December 2026

## 1. Introduction

This notice describes how the Tost Work desktop application (the "App"), published by Tommaso Barbera, a private individual (the "Author"), handles the data of its users (each a "User"). The App collects no data about the User: it has no accounts, no usage statistics and no telemetry, and the Author operates no server that receives the User's data. This notice is drawn up in Italian and in English. In case of any discrepancy, the Italian version prevails.

## 2. Data kept on the User's computer

The App keeps the following information in its data folder:

- settings, projects, tasks with their history, and scheduled jobs;
- what the User writes in the "About you" section;
- copies of the files a task changed, which allow the original to be restored;
- the sources of deep research tasks, kept with the task: the title and address of each page, or the User's file they come from, and the passage used;
- the logs written while the "Show technical details and debug" option is on: the App's log and a detailed log of each task, which contains the text of the User's files and requests. Turning the option off stops new logs, but those already written stay in the data folder; a task's log is deleted together with the task;
- in test versions (dev, alpha and beta), the events log, which states what happened and when, without the text of tasks, file names or account details. Lines older than seven days are deleted when the App starts;
- the User's API key, encrypted with the operating system's secure storage. If the system offers no such storage, the key is kept only until the App is closed.

The skills the User creates are kept in `Documents/Tost Work/Skills`, and project files remain in the folders where the User keeps them.

The data folder is `~/Library/Application Support/Tost Work` on macOS, `%APPDATA%\Tost Work` on Windows and `~/.config/Tost Work` on Linux (`$XDG_CONFIG_HOME/Tost Work` if that variable is set). Deleting the App, this folder and `Documents/Tost Work` removes all the data the App stored. If the App is set to open at login, the User is advised to turn that option off in Settings first, so that the system no longer tries to start it.

## 3. Data sent to OpenAI and Anthropic

Tasks are carried out by Codex CLI, made by OpenAI, or by Claude Code, made by Anthropic, signed in to the User's account. While a task runs, these programs send OpenAI or Anthropic:

- the User's request, the User's answers to the artificial intelligence's questions and any attached files;
- the files the artificial intelligence reads in the project folder;
- the project's instructions written by the User;
- the name and the "When to use it" line of the skills that are on, and the text of the skills the artificial intelligence follows to carry out the task;
- what the User wrote in the "About you" section, which accompanies every task;
- the web searches made by the artificial intelligence.

The same data is sent when the User tries out a skill or has the artificial intelligence write one. If the User has another artificial intelligence continue a task, the company that makes it also receives the conversation held up to that point.

When a task is carried out by Claude Code, the web pages the artificial intelligence opens are requested directly from the User's computer. During deep research, with any artificial intelligence, the App also requests from the User's computer the pages given as sources, to check that they contain the passages quoted. The websites visited therefore receive the User's IP address, as they do with a browser.

Codex CLI keeps the User's sign-in in the App's data folder. Claude Code keeps it in the same folder or, on some systems such as macOS, in the operating system's secure storage. Signing out in Settings removes it in either case, and the User is advised to sign out before deleting the App. Codex CLI and Claude Code may also send OpenAI and Anthropic data on how the User uses them, as they do outside the App.

OpenAI and Anthropic process this data under their own privacy policies and the settings of the User's account, including whether conversations may be used to train their models:

- [OpenAI privacy policy](https://openai.com/policies/privacy-policy/)
- [Anthropic privacy policy](https://www.anthropic.com/legal/privacy)

To access, export or delete the data they hold, or to change training settings, the User may contact OpenAI or Anthropic through their account.

## 4. Data the User shares

- **Reporting a problem:** the "Report a problem" function opens the bug form on GitHub in the browser, with the App's version, the operating system and, in test versions, the last lines of the events log described in section 2 already filled in. The User may change or delete them before posting.
- **Reporting a result:** the "Report this result" function allows the User to report a result of the artificial intelligence to OpenAI or Anthropic. A report to OpenAI contains the kind of problem, the User's note and the code that identifies the conversation and, only if the User so chooses, the whole conversation, with the files and pages read during the task, and Codex CLI's technical logs. For a report to Anthropic, the App prepares an email with the kind of problem, the User's note and the model used, which the User sends. If the task ran on an OpenAI API key, the App instead opens OpenAI's report form in the browser, without filling in or sending any data, and it is the User who completes and sends it. The Author does not receive these reports.
- **Feedback:** the "Send feedback" function opens a new issue on GitHub in the browser, with the App's version, the operating system and the language already filled in. The User decides what to add before posting it. Issues on GitHub are public and subject to GitHub's privacy policy.
- **Exported logs:** the "Export logs" function creates a zip archive on the User's computer with the App's logs and a summary of the settings, with keys masked and without the User's name or accounts. If debug was on, the logs contain the text of the User's files and requests. The archive reaches others only if the User sends it.
- **Email:** if the User writes to the Author, the address and message are used solely to reply and are deleted once no longer needed.

## 5. Connections to GitHub for updates

The App connects to GitHub when it starts and every few hours to check whether a new version exists and to download it. Copies installed from the Microsoft Store or through apt are updated by that service instead. As with any internet connection, GitHub receives the User's IP address and processes it under its own privacy policy. On these occasions the App does not send the User's tasks, files or settings, nor any code that identifies the User.

## 6. Controller and the User's rights

The Author receives no personal data from the App, and the data kept on the User's computer remains solely at the User's disposal. OpenAI and Anthropic are responsible for the data sent to them, under their respective policies. For emails sent to the Author, the controller is Tommaso Barbera, whom the User may ask for access to or deletion of their data at the address in section 8. The User also has the right to lodge a complaint with the data protection authority of their country, which in Italy is the Garante per la protezione dei dati personali.

## 7. Changes to this notice

The Author may change this notice with a new version of the App. The updated version is distributed with the App and states its date at the top.

## 8. Contact

Tommaso Barbera, tommaso.barbera@tost.one
