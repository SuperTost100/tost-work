/**
 * What Home says above the box: the greeting for the time of day, then one line picked at random each time Home opens.
 *
 * Tost edits this file by hand. Keep the sentences you like, change or delete the others, add your own: each list
 * can be as long as you want, and the two languages don't need the same number. `{name}` is the user's name.
 */

export const GREETINGS = {
  it: {
    morning: "Buongiorno, {name}.",
    afternoon: "Buon pomeriggio, {name}.",
    evening: "Buonasera, {name}.",
  },
  en: {
    morning: "Good morning, {name}.",
    afternoon: "Good afternoon, {name}.",
    evening: "Good evening, {name}.",
  },
};

/** Under the greeting until the user has a task. */
export const FIRST_TASK = {
  it: "Iniziamo con la prima attività.",
  en: "Let's start your first task.",
};

/** Under the greeting once there are tasks, one at random. */
export const LINES = {
  it: [
    "Su cosa lavoriamo oggi?",
    "Da dove partiamo?",
    "Quale documento prepariamo?",
    "Su quale file vuoi lavorare?",
    "Di cosa hai bisogno?",
    "Cosa sbrighiamo per prima cosa?",
    "Che documento c'è da preparare?",
    "Cosa vuoi sistemare adesso?",
    "Quale file apriamo?",
    "Cosa portiamo avanti?",
  ],
  en: [
    "What are we working on today?",
    "Where should we start?",
    "Which file is next?",
    "What do you need to get done?",
    "What should we tackle first?",
    "Which document are we working on?",
    "What needs updating?",
    "What would you like to prepare?",
    "What's next on your list?",
    "What can we finish today?",
  ],
};
