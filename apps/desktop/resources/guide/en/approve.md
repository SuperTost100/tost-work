# When the AI asks to replace or delete a file

The AI makes new files without asking. Before it replaces a file that was already there, or deletes one, it stops and shows you a card, except in [a few cases](approve.md#notasked). The task turns to **needs you**, and the AI waits for your decision, for hours if need be.

## If it wants to replace a file {#replace}

The card says which file, and you have three options:

- **Allow overwrite**: the AI writes its version in place of yours. Tost Work keeps a copy of the one from before, and you can [restore it](restore.md).
- **Save as new file**: your file stays as it is, and the AI saves its version under another name. It's the right choice when you can't decide, because in the end you have both.
- **Don't save**: your file stays as it is, and the AI's version isn't saved.

## If it wants to delete a file {#delete}

- **Move to Trash** (on Windows, **Move to Recycle Bin**): the files named go to the computer's Trash or Recycle Bin, where you can get them back.
- **Don't delete**: they stay where they are, and the AI carries on with the rest of the work.

## Where to answer {#where}

You answer in the task. You also find it in **New task**, under the box, and on the [Board](board.md), where you can decide from the panel on the right. If notifications are on, Tost Work lets you know when it isn't in front.

## When it doesn't ask {#notasked}

- **This same task made the file, and the work isn't finished yet.** Once the AI has finished its answer, the file counts as yours and it asks before the next change.
- **You're trying a skill.** In a [trial](trial.md) there are only copies of your files.
- **A program the AI uses changes the file.** Tost Work reads commands before they run, but a script can change or delete a file without going through the card, and then the deletion doesn't go through the Trash. At the end of the work you find that file in the panel on the right, and usually you can [put the whole folder back as it was](restore.md#folder).

That's why it's worth keeping a backup of the folders that matter. With Claude on Windows there are more such cases, explained in [What the AI can touch on your computer](touch.md#systems).

You can't turn the cards off. **Ask fewer questions**, in Settings, doesn't remove them either.

## Read next {#next}

- [Put a file back as it was](restore.md)
- [What the AI can touch on your computer](touch.md)
- [Check what the AI did](review.md)
