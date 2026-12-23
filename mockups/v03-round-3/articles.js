// The guide's text for this mockup. Every text is [Italian, English].
//
// Inside a text:
//   <b>…</b>                    a name as it is written on screen
//   <a data-art="id">…</a>      a link to another article
//   <kbd data-k="mod N"></kbd>  keys, drawn as the computer in use writes them (⌘N on a Mac, Ctrl+N elsewhere)
//   <span class="tag mine">…</span>  a status tag, as the app shows it
//
// An article's body is a list of blocks:
//   { p }                      a paragraph
//   { h, id }                  a heading, with the name a link can jump to
//   { steps: [{ t, d, fig, open, more }] }  numbered steps: a title, a text, a figure, a button that opens the place
//   { tip }                    a tip
//   { list: [...] }            points with no order
//   { open, label }            a button that opens the place in the app the article is about
//   { level, d }               something inside the article that shows only from a level up
//   { next: [...] }            the articles to read after this one
//
// Four articles are written in full: first, restore, skill and jobs. The others have a title only.
window.GUIDE = {
  // The groups of the index, by what people want to do.
  groups: [
    { id: "start", name: ["Cominciare", "Getting started"], items: ["first", "connect", "window"] },
    { id: "files", name: ["File e progetti", "Files and projects"], items: ["project", "where", "quick", "instructions"] },
    { id: "check", name: ["Controllare e rimettere a posto", "Checking and restoring"], items: ["review", "restore", "approve", "board"] },
    { id: "skills", name: ["Skill", "Skills"], items: ["skill", "trial", "pickskill", "import"] },
    { id: "jobs", name: ["Lavori pianificati", "Jobs"], items: ["jobs", "missed"] },
    { id: "models", name: ["Modelli e account", "Models and accounts"], items: ["models", "limits", "switch"] },
    { id: "privacy", name: ["Privacy e sicurezza", "Privacy and safety"], items: ["sent", "touch"] },
    { id: "problems", name: ["Problemi", "Problems"], items: ["failed", "folder", "report"] },
  ],

  articles: {
    // ===== Written in full =====
    first: {
      title: ["La tua prima attività", "Your first task"],
      find: ["cominciare iniziare inizio primo avviare richiesta chiedere scrivere allegare casella", "start begin first new request ask write attach box"],
      lede: [
        "Un'attività è un lavoro che affidi all'AI con parole tue: scrivi cosa ti serve, le dai i file da cui partire e alla fine controlli quello che ha prodotto.",
        "A task is a job you hand to the AI in your own words: you write what you need, give it the files to start from, and at the end you check what it made.",
      ],
      body: [
        {
          steps: [
            {
              t: ["Apri Nuova attività", "Open New task"],
              d: [
                'Premi <b>Nuova attività</b> nella barra laterale, oppure <kbd data-k="mod N"></kbd> da qualsiasi punto dell\'app.',
                'Press <b>New task</b> in the sidebar, or <kbd data-k="mod N"></kbd> from anywhere in the app.',
              ],
              open: "home",
              label: ["Apri Nuova attività", "Open New task"],
            },
            {
              t: ["Scrivi cosa c'è da fare", "Write what should get done"],
              d: [
                'Nella casella scrivi la richiesta come la diresti a un collega: cosa ti serve, per chi e da cosa partire. Con <kbd data-k="shift enter"></kbd> vai a capo senza avviare.',
                'In the box, write the request as you\'d say it to a colleague: what you need, who it\'s for and what to start from. <kbd data-k="shift enter"></kbd> starts a new line without starting the task.',
              ],
              fig: "box",
              cap: ["La casella di Nuova attività, con una richiesta scritta.", "The New task box, with a request written in it."],
            },
            {
              t: ["Dalle i file e scegli il progetto", "Give it the files and choose the project"],
              d: [
                "Con <b>+</b> alleghi i file da cui partire, oppure li trascini nella casella. Sotto la casella scegli il progetto: l'AI lavora nella cartella di quel progetto e salva lì quello che crea. Con <b>Nessun progetto</b> lavora in una cartella temporanea.",
                "<b>+</b> attaches the files to start from, or you can drag them into the box. Under the box, choose the project: the AI works in that project's folder and saves what it makes there. With <b>No project</b> it works in a temporary folder.",
              ],
              more: [
                'Se non hai ancora un progetto, leggi <a data-art="project">Creare un progetto da una cartella</a>.',
                'If you don\'t have a project yet, read <a data-art="project">Make a project from a folder</a>.',
              ],
            },
            {
              t: ["Avvia, e rispondi se ti chiede qualcosa", "Start it, and answer if it asks"],
              d: [
                'Premi <kbd data-k="enter"></kbd> o la freccia in basso a destra nella casella. Se all\'AI manca un\'informazione te la chiede: scegli una delle risposte, oppure scrivila con parole tue. Mentre lavora vedi a che passo è, e con <b>Interrompi</b> (<kbd data-k="mod ."></kbd>) la fermi.',
                'Press <kbd data-k="enter"></kbd> or the arrow at the bottom right of the box. If the AI is missing something, it asks you: choose one of the answers, or write your own. While it works you can see which step it\'s on, and <b>Stop</b> (<kbd data-k="mod ."></kbd>) halts it.',
              ],
            },
            {
              t: ["Controlla il risultato", "Check the result"],
              d: [
                'Quando ha finito, l\'attività diventa <span class="tag mine">da vedere</span>. Sotto l\'anteprima del file, <b>Confrontalo con la tua richiesta</b> elenca cosa avevi chiesto, cosa l\'AI ha deciso da sola e cosa conviene controllare di persona. Se qualcosa non va, scrivilo nella casella in fondo e l\'AI corregge lo stesso file. Quando è tutto a posto, premi <b>Segna come controllata</b>.',
                'When it\'s done, the task turns <span class="tag mine">to check</span>. Under the file\'s preview, <b>Check it against your brief</b> lists what you asked, what the AI decided on its own and what\'s worth checking yourself. If something is off, say so in the box at the bottom and the AI fixes the same file. When it\'s all right, press <b>Mark as checked</b>.',
              ],
              fig: "review",
              cap: ["Il confronto con la richiesta, sotto l'anteprima del file.", "The check against your brief, under the file's preview."],
            },
          ],
        },
        {
          tip: [
            "Di' subito il formato del file, la lunghezza e il tono che vuoi. Sono le cose che l'AI altrimenti decide da sola, e che poi trovi sotto <b>Cosa ha deciso da solo</b>.",
            "Say the file format, the length and the tone you want up front. They are what the AI otherwise decides by itself, and what you then find under <b>What it decided on its own</b>.",
          ],
        },
        { h: ["E dopo", "What next"], id: "next" },
        {
          p: [
            'Se una correzione ha peggiorato il lavoro, puoi <a data-art="restore">rimettere i file com\'erano</a>. Se è un lavoro che rifarai, <a data-art="skill">crea una skill</a>, così non devi rispiegarlo ogni volta.',
            'If a correction made the work worse, you can <a data-art="restore">put the files back as they were</a>. If it\'s a job you\'ll do again, <a data-art="skill">make a skill</a>, so you don\'t have to explain it each time.',
          ],
        },
        { next: ["review", "restore", "skill"] },
      ],
    },

    restore: {
      title: ["Rimettere un file com'era", "Put a file back as it was"],
      find: [
        "ripristinare ripristina ripristino annullare annulla tornare indietro versione precedente recuperare sbagliato rovinato sovrascritto sostituito cartella cestino",
        "restore undo revert go back earlier previous version recover wrong overwritten replaced folder trash bin",
      ],
      lede: [
        "Prima che l'AI sostituisca un tuo file, Tost Work ne tiene una copia, e prima di ogni tuo messaggio copia la cartella in cui l'attività lavora. Se il risultato non ti convince puoi quindi tornare indietro, per un solo file o per tutti.",
        "Before the AI replaces one of your files, Tost Work keeps a copy of it, and before each message you send it copies the folder the task works in. So if you don't like the result you can go back, for one file or for all of them.",
      ],
      body: [
        { h: ["Un solo file", "One file"], id: "one" },
        {
          p: [
            "Vale per i file che c'erano già prima dell'attività e che l'AI ha sostituito. Un file che l'attività ha creato non ha una versione precedente: per quello c'è il ripristino della cartella, più sotto.",
            "This is for files that were there before the task and that the AI replaced. A file the task made has no earlier version: for that there's the folder's restore, further down.",
          ],
        },
        {
          steps: [
            {
              t: ["Apri l'attività che ha cambiato il file", "Open the task that changed the file"],
              d: [
                'La trovi tra le <b>Attività recenti</b>, oppure con <b>Cerca</b> (<kbd data-k="mod K"></kbd>).',
                'It\'s in <b>Recent tasks</b>, or you can find it with <b>Search</b> (<kbd data-k="mod K"></kbd>).',
              ],
            },
            {
              t: ["Trova il file nel pannello a destra", "Find the file in the panel on the right"],
              d: ["Sotto il nome di un file sostituito c'è scritto <b>Versione precedente</b>.", "Under the name of a replaced file it says <b>Earlier version</b>."],
              fig: "filerow",
              cap: ["Un file sostituito, tra i file dell'attività.", "A replaced file, among the task's files."],
            },
            {
              t: ["Premi Ripristina", "Press Restore"],
              d: [
                "Il file torna com'era prima che l'AI lo sostituisse, e la riga dice <b>Ripristinata</b>. Con <b>Annulla</b>, nella stessa riga, rimetti la versione dell'AI.",
                "The file goes back to how it was before the AI replaced it, and the row says <b>Restored</b>. <b>Undo</b>, in the same row, puts the AI's version back.",
              ],
            },
          ],
        },
        {
          p: [
            "Il pulsante è spento mentre l'attività lavora o aspetta una tua risposta.",
            "The button is off while the task is working or waiting for your answer.",
          ],
        },
        { h: ["Tutta la cartella", "The whole folder"], id: "folder" },
        {
          p: [
            "Riporta indietro tutto quello che l'AI ha fatto ai file dopo il tuo ultimo messaggio, compresi i file che ha creato.",
            "This takes back everything the AI did to the files after your last message, the files it made included.",
          ],
        },
        {
          steps: [
            {
              t: ["Premi Ripristina… nella riga Tutta la cartella", "Press Restore… in the row The whole folder"],
              d: ["È in fondo ai file dell'attività, e dice <b>Com'era prima del tuo ultimo messaggio</b>.", "It's at the end of the task's files, and says <b>As it was before your last message</b>."],
              fig: "folderrow",
              cap: ["La riga della cartella, sotto i file dell'attività.", "The folder's row, under the task's files."],
            },
            {
              t: ["Leggi cosa cambierà", "Read what will change"],
              d: [
                "La scheda elenca i file in tre gruppi: quelli che tornano com'erano, quelli che vanno nel Cestino perché li aveva creati l'AI, e quelli che restano come sono, per esempio perché li hai modificati tu dopo l'AI. Finché non confermi non cambia niente.",
                "The card lists the files in three groups: the ones that go back to how they were, the ones that go to the Trash because the AI made them, and the ones that stay as they are, for example because you changed them after the AI. Nothing changes until you confirm.",
              ],
            },
            {
              t: ["Premi Ripristina la cartella", "Press Restore the folder"],
              d: ["La conversazione resta. Se cambi idea, <b>Annulla</b> nella stessa riga rimette i file dell'AI.", "The conversation stays. If you change your mind, <b>Undo</b> in the same row puts the AI's files back."],
            },
          ],
        },
        {
          p: [
            "Tutti e due tornano indietro di un solo passo: il file a prima dell'ultima sostituzione, la cartella a prima del tuo ultimo messaggio.",
            "Both go back one step only: the file to before it was last replaced, the folder to before your last message.",
          ],
        },
        {
          tip: [
            "Non serve fare una copia a mano prima di chiedere una modifica. Quando l'AI vuole sostituire un tuo file, Tost Work te lo chiede e tiene la copia, e nella stessa scheda puoi scegliere <b>Salva come nuovo file</b> per tenerli tutti e due.",
            "You don't need to make a copy by hand before asking for a change. When the AI wants to replace one of your files, Tost Work asks you and keeps the copy, and in the same card you can choose <b>Save as new file</b> to keep both.",
          ],
        },
        { h: ["Quando non si può", "When it can't be done"], id: "cant" },
        {
          list: [
            [
              "<b>La cartella pesa più di 2 GB o ha troppi file.</b> Tost Work non riesce a copiarla prima di ogni messaggio, quindi la riga dice che non si può ripristinare. I singoli file sostituiti si ripristinano lo stesso.",
              "<b>The folder is larger than 2 GB or has too many files.</b> Tost Work can't copy it before each message, so the row says it can't be restored. Single replaced files can still be restored.",
            ],
            [
              "<b>Un'altra attività sta lavorando nella stessa cartella.</b> Potrai ripristinarla quando si ferma.",
              "<b>Another task is working in the same folder.</b> You can restore it when that task stops.",
            ],
            [
              "<b>Le versioni precedenti sono state eliminate.</b> Tost Work le tiene per 90 giorni e fino a 5 GB di spazio, e non elimina mai quelle di un'attività che lavora, che aspetta te o che è ancora da vedere. I due limiti si cambiano in Impostazioni, sotto <b>Attività e file</b>.",
              "<b>The earlier versions have been removed.</b> Tost Work keeps them for 90 days and up to 5 GB of space, and never removes those of a task that is working, waiting for you or still to check. You change the two limits in Settings, under <b>Tasks and files</b>.",
            ],
          ],
        },
        { open: "settings-tasks", label: ["Apri Attività e file", "Open Tasks and files"] },
        { h: ["Altri casi", "Other cases"], id: "other" },
        {
          list: [
            [
              "Un file che l'AI ha eliminato è nel Cestino del computer, da dove lo recuperi come ogni altro file.",
              "A file the AI deleted is in the computer's Trash, where you get it back like any other file.",
            ],
            [
              'In una <a data-art="quick">modifica veloce</a> l\'originale non viene toccato: l\'AI lavora su una copia finché non premi <b>Salva una copia</b>.',
              'In a <a data-art="quick">quick edit</a> your original isn\'t touched: the AI works on a copy until you press <b>Save a copy</b>.',
            ],
            [
              "Anche le skill tengono le versioni: in <b>Skill</b>, nella colonna a destra, sotto <b>Versioni</b> ognuna ha il suo <b>Ripristina</b>.",
              "Skills keep their versions too: in <b>Skills</b>, in the column on the right, each one under <b>Versions</b> has its own <b>Restore</b>.",
            ],
          ],
        },
        { next: ["approve", "review", "quick"] },
      ],
    },

    skill: {
      title: ["Creare una skill", "Make a skill"],
      find: ["skill creare nuova scrivere regole istruzioni modello ripetere sempre uguale insegnare", "skill make create new write rules instructions template repeat same teach"],
      lede: [
        "Una skill è il modo in cui fai un lavoro che ripeti spesso, scritto una volta sola. Ogni attività la segue quando il lavoro corrisponde, quindi non devi rispiegarlo ogni volta.",
        "A skill is how you do a kind of work you do often, written once. Every task follows it when the work matches, so you don't have to explain it each time.",
      ],
      body: [
        { open: "skills", label: ["Apri Skill", "Open Skills"] },
        { h: ["Falla scrivere all'AI", "Have the AI write it"], id: "ai" },
        {
          steps: [
            {
              t: ["Premi Nuova skill", "Press New skill"],
              d: [
                "È in alto a destra nella sezione <b>Skill</b>. Se non hai ancora skill tue, la casella del passo 2 è già sulla pagina.",
                "It's at the top right of the <b>Skills</b> section. If you have no skills of your own yet, the box of step 2 is already on the page.",
              ],
            },
            {
              t: ["Descrivi il lavoro", "Describe the work"],
              d: [
                "In <b>Falla scrivere all'AI</b> scrivi cosa deve saper fare la skill, come lo diresti a un collega: cosa ricevi, cosa deve uscire e le regole che segui sempre. Sotto la casella ci sono tre esempi da cui partire.",
                "Under <b>Have the AI write it</b>, write what the skill should know how to do, as you'd say it to a colleague: what you receive, what should come out and the rules you always follow. Under the box there are three examples to start from.",
              ],
              fig: "make",
              cap: ["La casella in cui descrivi la skill.", "The box where you describe the skill."],
            },
            {
              t: ["Premi Scrivi la skill", "Press Write the skill"],
              d: [
                'Oppure <kbd data-k="mod enter"></kbd>. L\'AI scrive il nome, <b>Quando usarla</b> e <b>Cosa fare</b>.',
                'Or <kbd data-k="mod enter"></kbd>. The AI writes the name, <b>When to use it</b> and <b>What to do</b>.',
              ],
            },
            {
              t: ["Controlla la bozza", "Check the draft"],
              d: [
                "Sopra il testo l'AI elenca le cose che non avevi detto e che ha deciso lei: leggile per prime, e cambia quello che non va. Con <b>Riscrivi</b> gliela fai scrivere di nuovo.",
                "Above the text the AI lists what you hadn't said and it decided by itself: read those first, and change what isn't right. <b>Rewrite</b> has it write the skill again.",
              ],
            },
            {
              t: ["Premi Salva", "Press Save"],
              d: [
                "Fino a quel momento la skill è una bozza, che resta lì finché non esci da Tost Work.",
                "Until then the skill is a draft, which stays there until you quit Tost Work.",
              ],
            },
          ],
        },
        {
          tip: [
            "<b>Quando usarla</b> è la riga che conta di più, perché è da lì che l'AI capisce se la skill serve per un'attività. Scrivila con le parole che useresti nella richiesta, per esempio «quando chiedo una proposta o un preventivo per un cliente».",
            "<b>When to use it</b> is the line that matters most, because it's how the AI tells whether the skill fits a task. Write it in the words you'd use in the request, for example \"when I ask for a proposal or a quote for a client\".",
          ],
        },
        { h: ["Oppure scrivila tu", "Or write it yourself"], id: "hand" },
        {
          p: [
            'Scegli <b>Scrivila tu</b> e riempi i tre campi. In <b>Cosa fare</b> metti i passaggi, uno per riga, come li spiegheresti a un nuovo collega. Con <kbd data-k="/"></kbd> a inizio riga, la riga diventa un titolo o un elenco. In <b>Allegati della skill</b> aggiungi i file che la skill deve avere sempre con sé, come un modello Word.',
            'Choose <b>Write it yourself</b> and fill in the three fields. In <b>What to do</b>, put the steps, one per line, as you\'d explain them to a new colleague. <kbd data-k="/"></kbd> at the start of a line turns it into a heading or a list. Under <b>Skill attachments</b>, add the files the skill should always have with it, such as a Word template.',
          ],
        },
        { h: ["Provala prima di usarla", "Try it before you use it"], id: "try" },
        {
          p: [
            'Con <b>Prova</b> l\'AI lavora con la skill com\'è sullo schermo, anche prima che tu la salvi. Lavora su copie dei file che le dai, quindi i tuoi non cambiano, e la prova non compare tra le attività. I dettagli sono in <a data-art="trial">Provare una skill</a>.',
            '<b>Try it</b> has the AI work with the skill as it is on screen, even before you save it. It works on copies of the files you give it, so yours don\'t change, and the trial isn\'t listed among your tasks. The details are in <a data-art="trial">Try a skill</a>.',
          ],
        },
        { h: ["Dove vale", "Where it's on"], id: "where" },
        {
          p: [
            'Una skill nuova è disponibile in tutti i progetti, e in un\'attività non devi fare niente: con <b>Skill automatica</b> l\'AI legge le skill adatte alla richiesta. Se vuoi sceglierne una tu, leggi <a data-art="pickskill">Scegliere la skill per un\'attività</a>.',
            'A new skill is available in every project, and in a task you don\'t have to do anything: with <b>Automatic skill</b> the AI reads the skills that fit the request. To choose one yourself, read <a data-art="pickskill">Choose the skill for a task</a>.',
          ],
        },
        {
          level: "intermediate",
          d: [
            "puoi tenere una skill solo in alcuni progetti, con <b>Scegli i progetti…</b> nella colonna a destra.",
            "you can keep a skill in some projects only, with <b>Choose the projects…</b> in the column on the right.",
          ],
        },
        { next: ["trial", "pickskill", "import"] },
      ],
    },

    jobs: {
      title: ["Far partire un lavoro da solo", "Have a job start by itself"],
      // The section this article is about, and the level it shows from.
      section: "jobs",
      level: "intermediate",
      find: ["lavoro pianificato pianificare orario ogni giorno settimana mese automatico ripetere programmare", "job schedule scheduled time every day week month automatic repeat recurring"],
      lede: [
        "Un lavoro è un'attività che parte da sola: ogni lunedì, ogni mattina, il primo del mese. Tost Work lo avvia in orario e tiene quello che ha prodotto.",
        "A job is a task that runs by itself: every Monday, every morning, on the 1st of the month. Tost Work starts it on time and keeps what it made.",
      ],
      body: [
        { open: "jobs", label: ["Apri Lavori pianificati", "Open Jobs"] },
        {
          steps: [
            {
              t: ["Premi Nuovo lavoro", "Press New job"],
              d: [
                "È in alto a destra in <b>Lavori pianificati</b>. Serve almeno un progetto, perché un lavoro lavora nella cartella di un progetto.",
                "It's at the top right of <b>Jobs</b>. You need at least one project, because a job works in a project's folder.",
              ],
            },
            {
              t: ["Cosa", "What"],
              d: [
                "Dagli un nome, scegli il progetto e scrivi in <b>Cosa fare ogni volta</b> la richiesta, come faresti per un'attività.",
                "Give it a name, choose the project and write the request under <b>What to do each time</b>, as you would for a task.",
              ],
            },
            {
              t: ["Quando", "When"],
              d: [
                "Scegli ogni giorno, i giorni feriali, ogni settimana oppure ogni mese, e l'ora. Qui decidi anche cosa succede se a quell'ora il computer è spento: partire alla riaccensione, oppure aspettare la volta dopo.",
                "Choose every day, weekdays, every week or every month, and the time. Here you also decide what happens if the computer is off at that time: run when it's back on, or wait for the next time.",
              ],
            },
            {
              t: ["Risultato", "Result"],
              d: [
                "Scegli dove vanno i file. Ogni volta il lavoro salva file nuovi con la data nel nome, così quelli delle volte prima restano come sono.",
                "Choose where the files go. Each run saves new files with the date in their name, so the ones from earlier runs stay as they are.",
              ],
            },
            {
              t: ["Prova", "Try it"],
              d: [
                "<b>Salva ed esegui ora</b> lo fa partire subito, una volta, e gli orari restano come sono. Lo trovi tra le Recenti come ogni attività.",
                "<b>Save and run once</b> starts it now, one time, and its schedule stays as it is. It shows in Recent like any task.",
              ],
            },
          ],
        },
        {
          tip: [
            "Un lavoro parte solo se Tost Work è aperto. In Impostazioni, sotto <b>Notifiche e avvio</b>, puoi farlo aprire da solo quando accedi al computer.",
            "A job starts only while Tost Work is open. In Settings, under <b>Notifications and startup</b>, you can have it open by itself when you log in.",
          ],
        },
        { next: ["missed", "skill"] },
      ],
    },

    // ===== Title only, for the index and the search =====
    connect: { title: ["Collegare ChatGPT, Claude o la chiave del corso", "Connect ChatGPT, Claude or your course key"], find: ["account accesso accedere abbonamento chiave api login", "account sign in login subscription api key"] },
    window: { title: ["Cosa c'è nella finestra", "What's in the window"], find: ["barra laterale sezioni schermata pannello", "sidebar sections screen panel layout"] },
    project: { title: ["Creare un progetto da una cartella", "Make a project from a folder"], find: ["progetto cartella nuovo cliente", "project folder new client"] },
    where: { title: ["Dove finiscono i file che l'AI crea", "Where the files the AI makes go"], find: ["salvare salvati trovare cartella aprire mostra", "save saved find folder open show"] },
    quick: { title: ["Cambiare un solo file con una modifica veloce", "Change one file with a quick edit"], find: ["modifica veloce correggere refusi copia originale", "quick edit fix typos copy original"] },
    instructions: { title: ["Dare a un progetto le sue istruzioni", "Give a project its instructions"], find: ["istruzioni progetto regole tono lingua", "instructions project rules tone language"] },
    review: { title: ["Controllare il lavoro dell'AI", "Check what the AI did"], find: ["controllare verificare confronto richiesta deciso da solo errori", "check verify review brief decided mistakes"] },
    approve: { title: ["Quando l'AI chiede di sostituire o eliminare un file", "When the AI asks to replace or delete a file"], find: ["conferma consenti sostituire eliminare cestino sovrascrivere", "confirm allow replace delete trash overwrite"] },
    board: { title: ["Vedere tutte le attività nella Bacheca", "See every task on the Board"], section: "board", level: "intermediate", find: ["bacheca elenco colonne stato bozze", "board list columns status drafts"] },
    trial: { title: ["Provare una skill", "Try a skill"], find: ["prova provare test skill copie", "trial try test skill copies"] },
    pickskill: { title: ["Scegliere la skill per un'attività", "Choose the skill for a task"], find: ["scegliere skill automatica attività", "choose pick skill automatic task"] },
    import: { title: ["Importare una skill", "Import a skill"], find: ["importare zip cartella skill.md condividere", "import zip folder skill.md share"] },
    missed: { title: ["Se il computer è spento all'ora di un lavoro", "If the computer is off at a job's time"], section: "jobs", level: "intermediate", find: ["spento saltato riaccensione orario", "off skipped missed back on time"] },
    models: { title: ["Veloce, Equilibrato o Approfondito", "Fast, Balanced or Thorough"], find: ["modello ai veloce equilibrato approfondito ragionamento", "model ai fast balanced thorough reasoning"] },
    limits: { title: ["Quando l'abbonamento raggiunge il limite", "When your plan reaches its limit"], find: ["limite utilizzo abbonamento crediti piano", "limit usage subscription credits plan"] },
    switch: { title: ["Cambiare AI a metà di un'attività", "Change AI in the middle of a task"], find: ["cambiare modello chatgpt claude attività", "change switch model chatgpt claude task"] },
    sent: { title: ["Cosa viene inviato all'AI", "What is sent to the AI"], find: ["privacy dati inviati riservati clienti openai anthropic", "privacy data sent confidential clients openai anthropic"] },
    touch: { title: ["Cosa può toccare l'AI sul computer", "What the AI can touch on your computer"], find: ["sicurezza cartella permessi file eliminare fuori", "safety security folder permissions files delete outside"] },
    failed: { title: ["Un'attività non è riuscita", "A task didn't work"], find: ["errore non riuscita fallita internet connessione accesso scaduto", "error failed didn't work internet connection sign-in expired"] },
    folder: { title: ["La cartella di un progetto non si trova più", "A project's folder is missing"], find: ["cartella non trovata spostata rinominata disco", "folder missing not found moved renamed disk drive"] },
    report: { title: ["Segnalare un problema", "Report a problem"], find: ["segnalare problema bug feedback log", "report problem bug feedback logs"] },
  },
};
