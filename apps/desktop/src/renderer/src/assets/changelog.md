<!--
  What changed in each version, in plain language, newest first. A release adds one block at the top:

    ## 0.1.0-alpha
    ### en
    - **Short title:** one or two sentences on what the user sees.
    ### it
    - **Titolo breve:** la stessa cosa in italiano.

  A version is the numbers, then its stage before 1.0.0: 0.0.x-dev for dev builds, 0.1.0-alpha to 0.5.0-alpha, then
  -beta, then 1.0.0 with no stage. The app lists only the entries of its own stage, so the first alpha's entry sums
  up everything before it.

  Every version needs both languages. A version newer than the app isn't shown, so the entry for the next release can
  wait here until the release bumps the version.
-->

## 0.3.0-alpha

### en

- **Deep research:** Click the globe button beside "+" (or type "/" and choose Deep research) to investigate a topic across web sources and get a Word or PDF report with a linked source list at the end. You first approve a research plan showing your current usage, reset time, and an estimate. Tost Work checks each cited page word for word for its excerpt and flags anything missing or uncertain below the report. Ready-made buttons help you update the report, export figures to Excel, or make slides, and if you hit your plan limit, findings stay saved to resume automatically or continue with your other AI.
- **Built-in guide:** Open it from the Help menu (or press F1 on Windows and Linux) for short, step-by-step articles with drawings of what you see on screen and buttons that jump straight to the right screen. Context links also point to the matching article when a task fails, a project folder is missing, or a section is still empty.
- **Ask the AI about Tost Work:** Ask inside any task how something in the app works, and the AI checks the guide and What's new before replying, listing the articles it read below its answer.
- **Create a skill from a finished task:** Once a task finishes, click Create in the New skill row to turn your request, corrections, and answers into a reusable skill. The AI is instructed to leave out task-specific details like names, prices, and dates (though some may remain, so read the skill before sharing it), marks the rules that came from your feedback, and lets you either save a new skill or update a similar one.
- **Restore the whole folder:** Below a project task's files, click Restore under Whole folder to revert every file the AI edited or deleted since your last message and move files it created to the Trash (or Recycle Bin on Windows). Files you edited yourself stay untouched, and you can undo the restore if needed.
- **Quick references with "/" and "@":** Type "/" to insert skills into your text or pick an action, and "@" to reference a project file. Confirm with Enter or Tab, and delete a skill like any character.
- **Long tasks keep going:** When a conversation gets too long for the AI to hold in memory, it summarises earlier messages automatically and marks where that happened. If it still does not fit, Continue in a new task carries over your request, the files created so far, and a record of the conversation.
- **Switch AI mid-task:** Change to a model from your other connected AI directly from a task's settings. It applies from your next message, passing along the conversation and project files and marking where the new AI takes over.
- **Move a Quick edit into a project:** Click Move to project to copy the files into a project folder and continue the conversation there. A confirmation card shows what moves and what stays, without overwriting existing files.
- **Tasks and files settings:** Turn on Ask fewer questions so the AI asks fewer questions and lists what it chose and why at the end, while confirmations before replacing or deleting files stay active. The same page lets you check previous file versions and set how long to keep them and how much disk space they may use, and turn off suggestions for Jobs or Skills (which the AI may show after a task, at most once per task).
- **Newer Claude models:** With Claude, Balanced now uses Sonnet 5.6 and Thorough Opus 5.6 (5.5 on Claude Code older than 2.1.354), while Fast stays on Haiku 5.5. The full model list comes from Claude Code, so future models appear there when you update it.
- **Better PDFs from Word files:** PDFs created from Word documents now keep page margins, headers, footers, and the right page numbers on every page (before, including in 0.2.0 alpha, pages after the first had no top and bottom margins and page numbers were wrong). When the AI corrects a file and creates its PDF again, the new PDF replaces the previous one it made.
- **Smaller improvements:** A dedicated keyboard shortcuts window is now in the Help menu (⌘/ on Mac, Ctrl+/ on Windows and Linux). New Word documents use cleaner paragraph spacing and shaded table headers. The AI replies in the language you write in. Dragging a single SKILL.md file imports only that file; drag the whole folder to include its attached files.

### it

- **Ricerca approfondita:** Clicca sul pulsante con il globo accanto a "+" (oppure digita "/" e scegli Ricerca approfondita) per indagare un tema su più fonti web e ottenere un report Word o PDF con le fonti collegate in fondo. Prima approvi un piano di ricerca che mostra il consumo del tuo abbonamento, quando si azzera e una stima. Tost Work verifica parola per parola gli estratti sulle pagine citate e segnala sotto il report eventuali discrepanze o punti incerti. Dei pulsanti pronti ti aiutano ad aggiornare il report, esportare i dati in Excel o creare una presentazione, e se raggiungi il limite il lavoro resta salvo per riprendere da solo o con l'altra AI.
- **Guida integrata nell'app:** Aprila dal menu Aiuto (o premi F1 su Windows e Linux) per trovare articoli brevi e pratici con i disegni di ciò che vedi sullo schermo e pulsanti che aprono subito la schermata giusta. Trovi anche collegamenti diretti quando un'attività va in errore, manca la cartella di un progetto o una sezione è ancora vuota.
- **Chiedi all'AI come usare Tost Work:** Chiedi in qualsiasi attività come fare qualcosa nell'app: l'AI consulta la guida e le Novità prima di rispondere e indica sotto la risposta gli articoli letti.
- **Crea una skill da un'attività finita:** Al termine di un'attività, clicca su Crea nella riga Nuova skill per trasformare la richiesta, le tue correzioni e le tue risposte in una skill riutilizzabile. L'AI ha l'istruzione di escludere i dettagli specifici di quel lavoro come nomi, prezzi e date (qualcosa potrebbe comunque restare, quindi rileggi la skill prima di condividerla), evidenzia le regole nate dalle tue indicazioni e ti permette di salvare una nuova skill o aggiornare una skill simile.
- **Ripristina l'intera cartella:** Sotto i file di un'attività di progetto, clicca su Ripristina in Intera cartella per riportare indietro tutti i file modificati o eliminati dall'AI dopo il tuo ultimo messaggio e spostare nel Cestino quelli che ha creato. I file che hai modificato tu restano intatti e puoi annullare il ripristino se serve.
- **Richiami rapidi con "/" e "@":** Digita "/" per inserire skill nel testo o scegliere un'azione, e "@" per richiamare un file del progetto. Conferma con Invio o Tab e rimuovi ogni skill come un carattere.
- **Le attività lunghe proseguono:** Quando una conversazione supera lo spazio che l'AI riesce a gestire, i messaggi precedenti vengono riassunti in automatico con una riga che indica il punto del riassunto. Se lo spazio non basta comunque, Continua in una nuova attività porta con sé la richiesta, i file creati finora e la cronologia della conversazione.
- **Cambia AI a metà attività:** Dalle impostazioni dell'attività puoi passare a un modello dell'altra AI collegata. Il cambio vale dal prossimo messaggio, trasferisce la conversazione e i file della cartella e segnala il punto in cui subentra la nuova AI.
- **Sposta una Modifica veloce in un progetto:** Clicca su Sposta in un progetto per trasferire i file nella cartella del progetto e continuare lì la conversazione. Prima vedi una scheda con ciò che viene spostato e ciò che resta dov'è, senza mai sovrascrivere i file già presenti.
- **Impostazioni Attività e file:** Attiva Fai meno domande perché l'AI faccia meno domande ed elenchi alla fine cosa ha scelto e perché, mantenendo attive le conferme prima di sostituire o eliminare file. Dalla stessa pagina puoi controllare le versioni precedenti dei file, decidere per quanto tempo conservarle e quanto spazio possono usare, e disattivare i suggerimenti per Lavori pianificati o Skill (che l'AI può proporre dopo un'attività, al massimo una volta per attività).
- **Nuovi modelli Claude:** Con Claude, Equilibrato usa ora Sonnet 5.6 e Approfondito Opus 5.6 (5.5 con Claude Code precedente alla 2.1.354), mentre Veloce resta su Haiku 5.5. L'elenco completo dei modelli arriva ora da Claude Code, quindi i futuri modelli compaiono lì quando lo aggiorni.
- **PDF migliori dai file Word:** I PDF creati da documenti Word mantengono ora i margini, l'intestazione, il piè di pagina e i numeri di pagina corretti su ogni pagina (prima, anche nella 0.2.0 alpha, le pagine dopo la prima erano senza margini superiore e inferiore e la numerazione era sbagliata). Quando l'AI corregge un file e rigenera il PDF, il nuovo file sostituisce quello che aveva già creato.
- **Miglioramenti minori:** Le scorciatoie da tastiera hanno una finestra dedicata nel menu Aiuto (⌘/ su Mac, Ctrl+/ su Windows e Linux). I nuovi documenti Word hanno una spaziatura migliore tra i paragrafi e l'intestazione delle tabelle colorata. L'AI risponde nella lingua in cui scrivi. Trascinando un singolo file SKILL.md viene importato solo quel file; trascina l'intera cartella per includere gli allegati.

## 0.2.4-dev

### en

- **Deep research:** type "/" in the task box and choose it to have the AI search the web from several angles, read many pages and write a report in Word or PDF. First it shows you a plan with its questions, where it looks and how deep it goes, and it starts only when you press the button. Each number in the report leads to its source, and what's uncertain is listed under it. If your plan reaches its limit halfway, what was found stays, and the research can resume by itself or carry on with the other AI.
- **Long tasks go on:** when a conversation gets longer than the AI can keep in mind, the AI summarises it and carries on. A line in the conversation shows where that happened, and opens onto what stayed as it was and what was shortened.
- **Continue in a new task:** when a conversation is too long even for a summary, you now see why and what to do. One button opens a new task with your request, the files made so far and a record of the conversation, and another tries again in the same task. Tost Work also suggests the new task once, after the third summary.
- **How full the conversation is:** at the Expert level, the task's settings show how full the conversation is, and "Summarise" shortens it whenever the AI isn't working.
- **Smaller changes:** new Word documents have more space between paragraphs and a coloured first row in their tables, and web addresses in them open when you click them. A SKILL.md you drop on Skills comes in on its own, without the files next to it. To bring those too, drop the whole folder. When you stop a task, or it fails, the files a script had already made are listed too.

### it

- **Ricerca approfondita:** digita «/» nella casella dell'attività e sceglila, e l'AI cerca sul web da più punti di vista, legge molte pagine e scrive un report in Word o in PDF. Prima ti mostra un piano con le domande, dove cerca e quanto a fondo va, e parte solo quando premi il pulsante. Ogni numero nel report porta alla sua fonte, e sotto trovi quello che è rimasto incerto. Se il tuo abbonamento raggiunge il limite a metà, quello che ha trovato resta, e la ricerca può riprendere da sola o continuare con l'altra AI.
- **Le attività lunghe vanno avanti:** quando una conversazione supera quello che l'AI riesce a tenere a mente, l'AI la riassume e continua. Una riga nella conversazione mostra dove è successo, e si apre su cosa è rimasto com'era e cosa è stato accorciato.
- **Continua in una nuova attività:** quando una conversazione è troppo lunga anche per essere riassunta, ora vedi perché e cosa puoi fare. Un pulsante apre una nuova attività con la tua richiesta, i file fatti finora e quello che vi siete detti, e un altro riprova nella stessa attività. Tost Work ti propone la nuova attività anche dopo il terzo riassunto, una volta sola.
- **Quanto è piena la conversazione:** al livello Esperto, le impostazioni dell'attività dicono quanto è piena la conversazione, e «Riassumi» la accorcia quando l'AI non sta lavorando.
- **Cambiamenti più piccoli:** i nuovi documenti Word hanno più spazio tra i paragrafi e la prima riga delle tabelle colorata, e gli indirizzi web si aprono con un clic. Un file SKILL.md trascinato su Skill entra da solo, senza i file che ha accanto. Per portare anche quelli, trascina tutta la cartella. Quando interrompi un'attività, o non riesce, nell'elenco ci sono anche i file già creati da uno script.

## 0.2.3-dev

### en

- **A guide inside the app:** open it from the Help menu, or with F1 on Windows and Linux. It has 26 short articles on how to do things, with the steps and drawings of what you see on screen, and buttons that open the right place in the app. You can search it, and the search of the whole app finds its articles too.
- **Ask the AI about Tost Work:** ask in a task how to do something in the app, and the AI looks it up in the guide and in What's new before it answers. Under the answer you see which articles it read, and "Show me where" points to the place on screen. "Ask the AI", in the guide, opens a new task for your question.
- **Help where you need it:** a small link opens the right article when a task fails, when a project's folder is missing, when a file can't be put back, and in the sections that are still empty.
- **Sections that fit your work:** when a task looks like something you'll do again, the AI can suggest Jobs or Skills under its answer, at most once per task. If you'd rather not see it, turn it off in Settings, in Tasks and files.

### it

- **Una guida dentro l'app:** si apre dal menu Aiuto, o con F1 su Windows e Linux. Ha 26 articoli brevi su come fare le cose, con i passaggi, i disegni di quello che vedi sullo schermo e i pulsanti che aprono il punto giusto dell'app. Puoi cercarci dentro, e anche la ricerca di tutta l'app trova i suoi articoli.
- **Chiedi all'AI come funziona Tost Work:** chiedi in un'attività come si fa una cosa nell'app, e l'AI la cerca nella guida e nelle Novità prima di risponderti. Sotto la risposta vedi quali articoli ha letto, e «Mostrami dov'è» ti indica il punto sullo schermo. «Chiedi all'AI», nella guida, apre una nuova attività per la tua domanda.
- **Aiuto dove serve:** un piccolo collegamento apre l'articolo giusto quando un'attività non riesce, quando manca la cartella di un progetto, quando un file non si può rimettere com'era e nelle sezioni ancora vuote.
- **Le sezioni adatte al tuo lavoro:** quando un'attività sembra una cosa che rifarai, l'AI può suggerirti Lavori pianificati o Skill sotto la risposta, al massimo una volta per attività. Se preferisci non vederlo, spegnilo nelle Impostazioni, in Attività e file.

## 0.2.2-dev

### en

- **Make a skill from a task:** when a task is done, "New skill" beside it has the AI write a skill from your request, your corrections and your answers. The AI is told to leave out names, prices and dates, and the lines that come from your corrections and answers are marked. If you already have a similar skill, you can add the new rules to that one.
- **"/" and "@" in the task box:** type "/" to choose a skill or an action, and "@" to point the AI to a file in the project's folder.
- **Keyboard shortcuts:** they now have a card of their own, in the Help menu and in Settings, which lists them by where they work. ⌘/ on a Mac or Ctrl+/ on Windows and Linux opens and closes it. If your keyboard has "/" on Shift+7, press Shift too. Ctrl and + now makes the text bigger on Italian keyboards as well.

### it

- **Una skill da un'attività:** quando un'attività è finita, «Nuova skill» accanto fa scrivere all'AI una skill a partire dalla tua richiesta, dalle tue correzioni e dalle tue risposte. L'AI ha l'istruzione di lasciare fuori nomi, prezzi e date, e le righe che vengono dalle tue correzioni e dalle tue risposte sono segnate. Se hai già una skill simile, puoi aggiungere a quella le regole nuove.
- **«/» e «@» nella casella dell'attività:** digita «/» per scegliere una skill o un'azione, e «@» per indicare all'AI un file della cartella del progetto.
- **Scorciatoie da tastiera:** hanno ora una scheda tutta loro, nel menu Aiuto e nelle Impostazioni, che le elenca in base a dove funzionano. Si apre e si chiude con ⌘/ su Mac o Ctrl+/ su Windows e Linux. Se sulla tua tastiera «/» è Maiusc+7, premi anche Maiusc. Inoltre Ctrl e + ora ingrandisce il testo anche sulle tastiere italiane.

## 0.2.1-dev

### en

- **Another AI in the same task:** the model in a started task can now be one from the other AI too. It counts from your next message: the new AI reads the conversation and the files in the folder, and the task says from where it answers.
- **A quick edit becomes a project's task:** "Move to a project", at the top of a quick edit and in its menu, puts its files in the project's folder and carries on the conversation there. A card first shows what goes in, under which name, and what stays. Nothing already in the project is replaced.
- **Restore the whole folder:** under a project task's files, "The whole folder" puts back everything the AI changed or deleted since your last message, and moves what it made to the Trash (the Recycle Bin on Windows). The files you changed yourself stay as they are, and you can undo the restore.
- **Ask fewer questions:** a switch in the new Settings page, Tasks and files. The AI asks only what it can't decide by itself, and when the work is done it tells you what it chose and why. The cards that ask before a file is replaced or deleted stay.
- **Space for earlier versions of files:** the same page shows how much space they take, for how long to keep them and how much space they may use, with "Free up space…" to remove them at once. The versions of a task that is working, waiting for you or still to check always stay.
- **Smaller changes:** a skill's trial that ends without its list of decisions now asks the AI for it once more. A task on an AI you haven't signed in to says so, instead of saying that the sign-in has expired. The AI answers in the language you write in, also when your profile is in another one.

### it

- **Un'altra AI nella stessa attività:** il modello di un'attività già partita ora può essere anche quello dell'altra AI. Vale dal prossimo messaggio: la nuova AI legge la conversazione e i file della cartella, e l'attività indica da dove risponde lei.
- **Una modifica veloce diventa un'attività di un progetto:** «Sposta in un progetto», in alto nella modifica veloce e nel suo menu, mette i suoi file nella cartella del progetto e fa continuare lì la conversazione. Prima una scheda mostra cosa ci va, con che nome, e cosa resta dov'è. Niente di quello che c'è già nel progetto viene sostituito.
- **Ripristinare tutta la cartella:** sotto i file di un'attività di un progetto, «Tutta la cartella» rimette com'era tutto quello che l'AI ha modificato o eliminato dopo il tuo ultimo messaggio, e sposta nel Cestino quello che ha creato. I file che hai modificato tu restano come sono, e il ripristino si può annullare.
- **Meno domande:** un interruttore nella nuova pagina delle Impostazioni, Attività e file. L'AI ti chiede solo quello che non può decidere da sola, e a lavoro finito ti dice cosa ha scelto e perché. Le conferme prima di sostituire o eliminare un file restano.
- **Lo spazio delle versioni precedenti dei file:** la stessa pagina mostra quanto spazio occupano, per quanto tempo tenerle e quanto spazio possono usare, con «Libera spazio…» per eliminarle subito. Le versioni di un'attività che lavora, aspetta te o è ancora da vedere restano sempre.
- **Cambiamenti più piccoli:** se la prova di una skill finisce senza l'elenco delle decisioni, ora l'app lo chiede all'AI un'altra volta. Un'attività su un'AI a cui non hai fatto l'accesso lo dice, invece di scrivere che l'accesso è scaduto. L'AI risponde nella lingua in cui scrivi, anche quando il tuo profilo è in un'altra.

## 0.2.0-alpha

### en

- **Updates inside the app:** from this version, Tost Work looks for new versions by itself, downloads them in the background and shows "Restart to update" at the bottom of the sidebar. Settings has a page, Updates and reset, with the version and "Check now". On Linux the AppImage updates itself, and Debian and Ubuntu can now install Tost Work with apt, which brings new versions with the system's updates. The Microsoft Store version is updated by the Store.
- **A skill written by the AI:** a new skill asks who writes it. With "Have the AI write it", you say what the skill should know how to do and the AI fills in the name, "When to use it" and "What to do", then lists what it decided because you hadn't said it. With "Write it yourself", you fill in the fields. Nothing is saved until you press Save, and until then the draft stays in the list while you open other skills and sections.
- **Try a skill before saving it:** "Try it" runs the skill as it is on screen, unsaved changes included, in a panel beside it. It works on copies of your files, asks you nothing and lists what it decided by itself, so your own files stay as they are.
- **Skills for each project:** a project's page has a Skills row with a switch for each of your skills, and from Intermediate "Choose the projects…" in Skills keeps a skill in the projects you tick. Under the task box you can choose the skill a task follows, and in a started task Change counts from your next message.
- **An AI for each project:** a project's page has "AI for new tasks". New tasks in the project start on the AI and model you pick there.
- **Bold, italic and lists in the task box:** typed, pasted or made with Ctrl+B and Ctrl+I (Cmd on a Mac), and shown the same way in the task. Enter still sends, inside a list too, and Shift+Enter starts the next item.
- **A wider board:** in a wide window, the Board's list adds the columns "Files" and "Made with", and each row shows the AI's last answer.
- **Reset the app or one project:** "Reset Tost Work" in Updates and reset clears your tasks, projects and settings, and "Reset the project…" in a project's ⋯ menu clears only that project's tasks. Both list first what goes and what stays. The files in your folders, your skills and your sign-ins stay.
- **Update each AI from Settings:** each AI in Settings > AI accounts shows the version of Claude Code or Codex it runs through, with an Update button.
- **Clearer messages:** an expired sign-in, a plan that reached its usage limit and a folder that stopped answering each get a message in the app's language, with what to do next.
- **Smaller changes:** double-click a task's title to rename it. A right-click on a task in a project's list opens the task's menu. A question where several answers fit lets you tick more than one. In a skill, "What to do" can switch between Formatted and Markdown from Intermediate. Many smaller fixes from testing on Mac, Windows and Linux.

### it

- **Aggiornamenti dentro l'app:** da questa versione Tost Work cerca da solo le nuove versioni, le scarica in background e mostra «Riavvia per aggiornare» in fondo alla barra laterale. Nelle Impostazioni c'è la pagina Aggiornamenti e reset, con la versione e «Controlla ora». Su Linux l'AppImage si aggiorna da sola, e su Debian e Ubuntu ora puoi installare Tost Work con apt, che porta le nuove versioni insieme agli aggiornamenti del sistema. La versione del Microsoft Store resta aggiornata dallo Store.
- **Una skill scritta dall'AI:** una nuova skill chiede chi la scrive. Con «Falla scrivere all'AI» dici cosa deve saper fare la skill, e l'AI compila il nome, «Quando usarla» e «Cosa fare» ed elenca quello che ha deciso perché non l'avevi detto. Con «Scrivila tu» compili tu i campi. Niente è salvato finché non premi Salva, e fino ad allora la bozza resta nell'elenco mentre apri altre skill e altre sezioni.
- **Prova una skill prima di salvarla:** «Prova» esegue la skill così com'è sullo schermo, comprese le modifiche non salvate, in un pannello accanto. Lavora su copie dei tuoi file, non fa domande ed elenca cosa ha deciso da sola, quindi i tuoi file restano come sono.
- **Skill per ogni progetto:** nella pagina di un progetto c'è la riga Skill, con un interruttore per ognuna delle tue skill, e da Intermedio «Scegli i progetti…» nella sezione Skill tiene una skill solo nei progetti che spunti. Sotto la casella dell'attività puoi scegliere la skill che l'attività segue, e in un'attività già partita Cambia vale dal prossimo messaggio.
- **Un'AI per ogni progetto:** nella pagina di un progetto c'è «AI per le nuove attività». Le nuove attività del progetto partono dall'AI e dal modello che scegli lì.
- **Grassetto, corsivo ed elenchi nel riquadro dell'attività:** scritti, incollati o fatti con Ctrl+B e Ctrl+I (Cmd su Mac), e mostrati allo stesso modo nell'attività. Invio continua a inviare, anche dentro un elenco, e Maiusc+Invio passa alla voce successiva.
- **Una Bacheca più larga:** in una finestra larga, l'elenco della Bacheca aggiunge le colonne «File» e «Fatta con», e ogni riga mostra l'ultima risposta dell'AI.
- **Azzerare l'app o un progetto:** «Azzera Tost Work», in Aggiornamenti e reset, cancella attività, progetti e impostazioni, e «Azzera il progetto…», nel menu ⋯ di un progetto, cancella solo le attività di quel progetto. Tutti e due mostrano prima cosa sparisce e cosa resta. I file nelle tue cartelle, le skill e gli accessi restano.
- **Aggiornare ogni AI dalle Impostazioni:** in Impostazioni > Account AI ogni AI mostra la versione di Claude Code o di Codex con cui funziona, con un pulsante Aggiorna.
- **Messaggi più chiari:** un accesso scaduto, un piano che ha raggiunto il limite di utilizzo e una cartella che non risponde più hanno ognuno un messaggio nella lingua dell'app, che dice cosa fare.
- **Cambiamenti più piccoli:** fai doppio clic sul titolo di un'attività per rinominarla. Il clic destro su un'attività nell'elenco di un progetto apre il suo menu. A una domanda a cui si adattano più risposte puoi spuntarne diverse. Da Intermedio, «Cosa fare» in una skill passa da Formattato a Markdown. E molte correzioni più piccole, dalle prove su Mac, Windows e Linux.

## 0.1.5-dev

### en

- **A skill written by the AI:** a new skill starts with "Describe it to the AI". Say what the skill should know how to do, press "Write the skill", and the AI fills in the name, "When to use it" and "What to do". Nothing is saved until you press Save, and the draft lists what the AI decided because you hadn't said it.
- **Try a skill before saving it:** "Try it" on a skill runs the draft on screen, unsaved changes included, in a panel beside it. You can give it files, and it works on copies in a folder of its own, so your files stay as they are. In a trial the AI asks you nothing and lists what it decided by itself. A trial with Claude on Windows isn't available, because there Claude isn't limited to the trial's folder.
- **Bold, italic and lists in the task box:** the box where you write a task now keeps bold, italic, bulleted and numbered lists, as you type them or paste them, and the task shows them the same way.
- **A wider board list:** in a wide window, the Board's list adds the columns "Files" and "Made with", and each row shows the first line of the AI's last answer.
- **Smaller fixes:** after a quick edit, the task box goes back to the project it had. A quick edit with no file no longer says the original stays as it is. The time a task waited on a card for you no longer counts in "Worked for".

### it

- **Una skill scritta dall'AI:** una nuova skill parte da "Descrivila all'AI". Scrivi cosa deve saper fare la skill, premi "Scrivi la skill" e l'AI compila il nome, "Quando usarla" e "Cosa fare". Niente è salvato finché non premi Salva, e la bozza elenca quello che l'AI ha deciso perché non l'avevi detto.
- **Prova una skill prima di salvarla:** "Prova" su una skill esegue la bozza che hai sullo schermo, comprese le modifiche non salvate, in un pannello accanto. Puoi darle dei file, e lavora su copie in una cartella sua, quindi i tuoi file restano come sono. Nella prova l'AI non fa domande ed elenca cosa ha deciso da sola. La prova con Claude su Windows non è disponibile, perché lì Claude non è limitato alla cartella della prova.
- **Grassetto, corsivo ed elenchi nel riquadro dell'attività:** il riquadro in cui scrivi un'attività ora mantiene grassetto, corsivo, elenchi puntati e numerati, sia scritti sia incollati, e l'attività li mostra allo stesso modo.
- **Un elenco più largo nella Bacheca:** in una finestra larga, l'elenco della Bacheca aggiunge le colonne "File" e "Fatta con", e ogni riga mostra la prima riga dell'ultima risposta dell'AI.
- **Correzioni più piccole:** dopo una modifica veloce, il riquadro dell'attività torna al progetto che aveva. Una modifica veloce senza file non dice più che l'originale resta com'è. Il tempo in cui un'attività ha aspettato una tua risposta a una scheda non conta più in "Ha lavorato per".

## 0.1.4-dev

### en

- **Usage limits in your language:** when your ChatGPT or Claude plan reaches its usage limit, the task now says so in the app's language, with the time the limit resets when the AI gives one. A model that needs usage credits tells you to pick another model or add credits. Before, the task showed the AI's own message in English.
- **A skill switched off while a task runs:** when you switch off a skill in a project, a task that already read it stops following it from your next message. If you had chosen that skill for the task, the Skill row goes back to Automatic.
- **Smaller fixes:** the Claude sign-in code field now has a short hint instead of the AI's own prompt. An update check that GitHub turns away for too many requests says to try again in an hour, instead of blaming your connection. An empty bullet in a skill now stays an empty bullet when you save. Tab stays inside a dialog. In a window 1024 px wide, Save stays beside the skill's name and the skill's buttons stay in their column.

### it

- **Limiti di utilizzo nella tua lingua:** quando il tuo piano ChatGPT o Claude raggiunge il limite di utilizzo, ora l'attività lo dice nella lingua dell'app, con l'ora in cui il limite si azzera se l'AI la indica. Un modello che richiede crediti di utilizzo ti dice di sceglierne un altro o di aggiungere crediti. Prima l'attività mostrava il messaggio dell'AI, in inglese.
- **Una skill spenta mentre un'attività lavora:** quando spegni una skill in un progetto, un'attività che l'aveva già letta smette di seguirla dal tuo prossimo messaggio. Se l'avevi scelta tu per l'attività, la riga Skill torna su Automatica.
- **Correzioni più piccole:** il campo del codice di accesso a Claude ora ha un breve suggerimento al posto del messaggio dell'AI. Se GitHub rifiuta una ricerca di aggiornamenti perché ne ha ricevute troppe, l'app dice di riprovare tra un'ora invece di dare la colpa alla connessione. Un punto elenco vuoto in una skill ora resta vuoto quando salvi. Il tasto Tab resta dentro le finestre di dialogo. In una finestra larga 1024 px, Salva resta accanto al nome della skill e i pulsanti della skill restano nella loro colonna.

## 0.1.3-dev

### en

- **Updates inside the app:** Tost Work now looks for a new version by itself, downloads it in the background and shows "Restart to update" at the bottom of the sidebar. Settings has a new page, Updates and reset, with the version and "Check now". This is the first build that has it, so the next build is the first one it can install. The Microsoft Store version is still updated by the Store, and on Linux only the AppImage updates itself.
- **Reset the app or one project:** "Reset Tost Work" on the Updates and reset page clears your tasks, projects and settings and starts setup again. "Reset the project…" in a project's ⋯ menu clears only that project's tasks. Both first list what goes and what stays, and ask you to type the name. The files in your folders, your skills and your sign-ins stay.
- **An AI for each project:** a project's page has the row "AI for new tasks". Pick an AI and model there, and new tasks in the project start on it. The picker under the task box still changes only the next task.
- **Rename with a double-click:** double-click a task's title, in the task's header or in Recent tasks, to rename it. A right-click on a task in a project's list opens the same menu as in Recent tasks and on the Board.
- **Expired sign-ins:** when your Claude or ChatGPT sign-in has expired, the task now says so, with a button to Settings, where the AI shows "Sign in" again. Before, the task showed a technical message about a terminal command.
- **A folder that doesn't answer:** when a task starts in a folder on a drive that has stopped answering, the folder check now gives up after 15 seconds with a message, and Stop works at once. Before, the task kept running, and Tost Work couldn't quit.
- **Questions with several answers:** when the AI asks a question where more than one answer fits, the card says "You can choose more than one", and you can tick several and still add your own words.
- **Update each AI from Settings:** each AI in Settings > AI accounts shows the version of Claude Code or Codex it runs through, with an Update button that installs the newest one. While a task is using that AI, the button can be pressed once the task ends.
- **Skills for each project:** a project's page has a Skills row, and Manage opens a card with a switch for each of your skills. Tasks in the project read only the skills that are on, and a change counts from the next task. From Intermediate, "New skill for this project only" makes a skill that belongs to that project, and in Skills "Use in every project" and "Keep in one project only…" move a skill between one project and all of them.
- **Choose the skill a task follows:** once you have a skill of your own, a button under the task box, "Automatic skill" until you choose, lists the skills that are on in the task's project. The AI then follows the one you picked, and can still read others that fit. In a started task, the Skill row in the task's settings has Change, which counts from your next message, and "Skills it followed" marks your choice "Chosen by you".
- **Formatted or Markdown:** from Intermediate, "What to do" in a skill has two buttons, Formatted and Markdown, that switch between the formatted editor and the file's text in Markdown. Both views edit the same text, and switching changes nothing in the file. What the formatted editor can't show, such as comments and tags, appears as grey lines that stay in the file as they are, and "Open in Markdown" takes you where you can edit them. Before, a save from the formatted editor could drop the lines that define a link's address.
- **Smaller fixes:** after "Allow overwrite", a task no longer asks a second time to delete the same file. A link in a reply to a file in a folder with a space in its name now shows as its text. A long folder path is cut at its start, so the folder's name stays visible. More of the commands that replace a file on Windows now ask you first.

### it

- **Aggiornamenti dentro l'app:** ora Tost Work cerca da solo le nuove versioni, le scarica in background e mostra «Riavvia per aggiornare» in fondo alla barra laterale. Nelle Impostazioni c'è una nuova pagina, Aggiornamenti e reset, con la versione e «Controlla ora». Questa è la prima build che lo fa, quindi la prima che potrà installare da sola sarà la prossima. La versione del Microsoft Store resta aggiornata dallo Store, e su Linux si aggiorna da sola solo l'AppImage.
- **Azzerare l'app o un progetto:** «Azzera Tost Work», nella pagina Aggiornamenti e reset, cancella attività, progetti e impostazioni e fa ripartire la configurazione iniziale. «Azzera il progetto…», nel menu ⋯ di un progetto, cancella solo le attività di quel progetto. Tutti e due mostrano prima cosa sparisce e cosa resta, e chiedono di scrivere il nome. I file nelle tue cartelle, le skill e gli accessi restano.
- **Un'AI per ogni progetto:** nella pagina di un progetto c'è la riga «AI per le nuove attività». Scegli lì un'AI e un modello, e le nuove attività del progetto partono da quella. Il selettore sotto la casella dell'attività cambia sempre solo la prossima attività.
- **Rinominare con un doppio clic:** fai doppio clic sul titolo di un'attività, nell'intestazione o in Attività recenti, per rinominarla. Il clic destro su un'attività nell'elenco di un progetto apre lo stesso menu di Attività recenti e della Bacheca.
- **Accessi scaduti:** quando il tuo accesso a Claude o a ChatGPT è scaduto, ora l'attività lo dice, con un pulsante che porta alle Impostazioni, dove l'AI mostra di nuovo «Accedi». Prima l'attività mostrava un messaggio tecnico su un comando da Terminale.
- **Una cartella che non risponde:** quando un'attività parte in una cartella su un disco che ha smesso di rispondere, il controllo della cartella ora si arrende dopo 15 secondi con un messaggio, e Interrompi funziona subito. Prima l'attività restava in corso e Tost Work non riusciva a chiudersi.
- **Domande con più risposte:** quando l'AI fa una domanda a cui si adatta più di una risposta, la scheda dice «Puoi scegliere più risposte», e puoi spuntarne diverse e aggiungere anche parole tue.
- **Aggiornare ogni AI dalle Impostazioni:** in Impostazioni > Account AI ogni AI mostra la versione di Claude Code o di Codex con cui funziona, con un pulsante Aggiorna che installa la più recente. Se un'attività sta usando quell'AI, il pulsante si può premere quando l'attività finisce.
- **Skill per ogni progetto:** nella pagina di un progetto c'è la riga Skill, e Gestisci apre una scheda con un interruttore per ognuna delle tue skill. Le attività del progetto leggono solo le skill accese, e una modifica vale dalla prossima attività. Da Intermedio, «Nuova skill solo per questo progetto» crea una skill che appartiene a quel progetto, e nella sezione Skill «Usa in tutti i progetti» e «Tieni solo in un progetto…» spostano una skill da un progetto a tutti e viceversa.
- **Scegliere la skill che un'attività segue:** quando hai almeno una skill tua, sotto la casella dell'attività c'è un pulsante, «Skill automatica» finché non scegli, che elenca le skill accese nel progetto dell'attività. L'AI segue quella che hai scelto e può comunque leggere le altre adatte. In un'attività già partita, la riga Skill nelle impostazioni dell'attività ha Cambia, che vale dal prossimo messaggio, e in «Skill seguite» la tua scelta è segnata come «Scelta da te».
- **Formattato o Markdown:** da Intermedio, «Cosa fare» in una skill ha due pulsanti, Formattato e Markdown, che passano dall'editor formattato al testo del file in Markdown. Le due viste modificano lo stesso testo, e passare dall'una all'altra non cambia niente nel file. Quello che l'editor formattato non sa mostrare, come commenti e tag, compare in righe grigie che restano nel file così come sono, e «Apri in Markdown» ti porta dove puoi modificarle. Prima, salvando dall'editor formattato si potevano perdere le righe che definiscono l'indirizzo di un link.
- **Correzioni più piccole:** dopo «Consenti di sostituire» un'attività non chiede più una seconda volta di eliminare lo stesso file. Un link a un file in una cartella con uno spazio nel nome ora si vede come testo. Un percorso lungo viene tagliato all'inizio, così il nome della cartella resta visibile. Su Windows, altri comandi che sostituiscono un file ora ti chiedono prima il permesso.

## 0.1.0-alpha

### en

- **The first alpha of Tost Work:** a desktop app that has ChatGPT or Claude do real work on your documents, through the official Codex and Claude Code programs and your own subscription or API key. It's in Italian and English and runs on Mac, Windows and Linux.
- **Projects and tasks:** a task in a project works inside the project's folder. The AI makes and changes Word, Excel, PowerPoint and PDF files there, asks you questions when it needs a decision, and ends with the files it touched, a preview of the Word, Excel, PDF, image and text files, and a check against what you asked when the AI makes one.
- **Earlier versions kept:** when the AI replaces or deletes one of your files with its own tools, or with a command that names the file, Tost Work keeps the previous version, which you can restore with one click, or moves the file to the Trash. Most of those commands ask you first. A script that goes through the whole folder can still change files without a copy, so keep a backup of the folders that matter.
- **Quick edit, Skills, Jobs and the Board:** drop a file and say what to change, and the AI works on a copy of it. Skills are instructions the AI follows, which you write yourself or start from the built-in guides. Jobs run requests that repeat on a schedule, and the Board shows every task.
- **Your level, your sections:** setup asks how you use AI today, from Beginner to Expert, and shows the sections that fit. The optional sections can be turned on or off in Settings.
- **Still an alpha:** some bugs are known and listed on GitHub. Tost Work doesn't update itself yet, so download each new version from the releases page.

### it

- **La prima alpha di Tost Work:** un'app per computer che fa lavorare ChatGPT o Claude sui tuoi documenti, attraverso i programmi ufficiali Codex e Claude Code e il tuo abbonamento o la tua chiave API. È in italiano e in inglese e funziona su Mac, Windows e Linux.
- **Progetti e attività:** un'attività di un progetto lavora dentro la cartella del progetto. L'AI crea e modifica lì file Word, Excel, PowerPoint e PDF, ti fa domande quando deve prendere una decisione e alla fine mostra i file che ha toccato, un'anteprima dei file Word, Excel, PDF, delle immagini e dei file di testo e, quando l'AI lo fa, un controllo rispetto a quello che avevi chiesto.
- **Le versioni precedenti restano:** quando l'AI sostituisce o elimina uno dei tuoi file con i suoi strumenti, o con un comando che nomina il file, Tost Work conserva la versione precedente, che puoi ripristinare con un clic, oppure sposta il file nel Cestino. La maggior parte di questi comandi ti chiede prima il permesso. Uno script che passa in rassegna tutta la cartella può comunque modificare dei file senza farne una copia, quindi tieni un backup delle cartelle importanti.
- **Modifica veloce, Skill, Lavori pianificati e Bacheca:** trascina un file e scrivi cosa cambiare, e l'AI lavora su una sua copia. Le skill sono istruzioni che l'AI segue, che puoi scrivere tu o ricavare dalle guide incluse. I Lavori pianificati eseguono le richieste che si ripetono, e la Bacheca mostra tutte le attività.
- **Il tuo livello, le tue sezioni:** la configurazione iniziale ti chiede come usi l'AI oggi, da Principiante a Esperto, e mostra le sezioni adatte. Le sezioni facoltative si possono attivare o disattivare nelle Impostazioni.
- **È ancora un'alpha:** alcuni problemi sono noti e sono elencati su GitHub. Tost Work non si aggiorna ancora da solo, quindi scarica ogni nuova versione dalla pagina delle release.

## 0.0.39-dev

### en

- **Tasks in a cloud folder no longer freeze the app:** starting a task in a project on Google Drive or another cloud or network folder could freeze Tost Work for a long time. Now you can keep using the app while the task reads the folder, and Stop works at once. If that takes more than a couple of seconds, the task says "Looking through the folder".
- **A task you stop before it starts remembers what you asked:** if you stopped a task before the AI read it and then sent another message, the AI got only that message. Now it gets your first request too.
- **A shorter report card:** the card of "Report this result" no longer shows the app's version, which isn't part of the report.

### it

- **Le attività in una cartella cloud non bloccano più l'app:** avviare un'attività in un progetto che sta su Google Drive, o in un'altra cartella cloud o di rete, poteva bloccare Tost Work a lungo. Ora puoi continuare a usare l'app mentre l'attività legge la cartella, e il pulsante Interrompi funziona subito. Se ci vuole più di un paio di secondi, nell'attività compare «Guardo nella cartella».
- **Un'attività interrotta prima di partire ricorda la richiesta:** se interrompevi un'attività prima che l'AI la leggesse e poi mandavi un altro messaggio, all'AI arrivava solo quello. Ora riceve anche la prima richiesta.
- **Una scheda più breve per le segnalazioni:** la scheda di «Segnala questo risultato» non mostra più la versione dell'app, che non fa parte della segnalazione.

## 0.0.38-dev

### en

- **A clear message when a project's folder is gone:** if a project's folder was moved or renamed, or is on a disk or cloud drive that isn't connected, a task in that project now stops straight away and says so, with the folder's path and what you can do. Before, it failed with a technical message in English.
- **Choose a project's folder again:** when a project's folder has been moved or renamed, the Folder row on the project's page says the folder isn't found and offers "Choose the folder". Pick the folder where it is now, and the project keeps its name, instructions, scheduled jobs and tasks, and new tasks work there. A task that already ran keeps its old folder, so a follow-up on it asks you to start a new task in the project.
- **The email to Anthropic no longer names Tost Work:** the email that "Write to Anthropic" prepares holds the kind of problem, your note, and the AI and model. It no longer names Tost Work or its version.
- **Logs without your name:** the debug logs and the zip that "Export logs" makes now mask the name you typed in setup wherever it stands as a whole word, also in logs written by earlier versions. "Tost Work" stays readable.
- **Two smaller privacy fixes:** a skill shown read-only keeps only its web links, and passwords and keys nested deep inside the data a log holds are now masked too.

### it

- **Un messaggio chiaro quando la cartella di un progetto non c'è più:** se la cartella di un progetto è stata spostata o rinominata, oppure si trova su un disco o un servizio cloud che non è collegato, un'attività di quel progetto ora si ferma subito e lo dice, indicando il percorso della cartella e cosa puoi fare. Prima falliva con un messaggio tecnico in inglese.
- **Scegli di nuovo la cartella di un progetto:** quando la cartella di un progetto è stata spostata o rinominata, la riga Cartella nella pagina del progetto dice che la cartella non si trova e propone "Scegli la cartella". Scegli la cartella dove si trova ora: il progetto mantiene nome, istruzioni, lavori pianificati e attività, e le nuove attività lavorano lì. Un'attività già partita resta legata alla vecchia cartella, quindi se le scrivi ancora ti chiede di avviarne una nuova nel progetto.
- **L'email ad Anthropic non nomina più Tost Work:** l'email che "Scrivi ad Anthropic" prepara contiene il tipo di problema, la tua nota, l'AI e il modello, e non nomina più Tost Work né la sua versione.
- **Log senza il tuo nome:** i log di debug e lo zip creato da «Esporta i log» ora oscurano il nome che hai scritto durante la configurazione ovunque compaia come parola intera, anche nei log scritti dalle versioni precedenti. «Tost Work» resta leggibile.
- **Due piccole correzioni per la privacy:** una skill mostrata in sola lettura mantiene solo i link web, e ora vengono oscurate anche le password e le chiavi annidate in profondità nei dati di un log.

## 0.0.37-dev

### en

- **Thorough on ChatGPT runs on GPT-6.2 Sol:** the Thorough choice with ChatGPT now uses GPT-6.2 Sol instead of GPT-6.1 Sol, still at High. If your ChatGPT plan or ChatGPT's program doesn't offer GPT-6.2 Sol yet, Thorough keeps the model it used before. Tasks you started on Thorough earlier still say Thorough.
- **Updated components:** Tost Work now runs on Electron 45.5.0 and reaches ChatGPT and Claude through cli-funnel 1.0.0. Nothing changes in how you use it.
- **Web links in a file's preview open in your browser:** a web link (https) in the preview of a file, such as one a task wrote, now opens the page in your browser, and other links do nothing. Before, a link could load the website inside Tost Work's window, with no way back to the app.
- **A previewed file can't change how Tost Work looks:** a file shown in a preview can no longer restyle or cover the app around it, such as its sidebar or its buttons.
- **Logs without your account:** with debug on, the logs of a ChatGPT task held the email address you're signed in to ChatGPT with. The logs no longer keep it, or any other email address, and they write your home folder as ~. "Export logs" also masks the logs written by earlier versions as it puts them in the zip.

### it

- **Approfondito con ChatGPT usa GPT-6.2 Sol:** la scelta Approfondito con ChatGPT ora usa GPT-6.2 Sol al posto di GPT-6.1 Sol, sempre con ragionamento Alto. Se il tuo piano di ChatGPT o il programma di ChatGPT non offrono ancora GPT-6.2 Sol, Approfondito continua a usare il modello di prima. Le attività che hai avviato prima su Approfondito continuano a indicare Approfondito.
- **Componenti aggiornati:** Tost Work ora gira su Electron 45.5.0 e comunica con ChatGPT e Claude tramite cli-funnel 1.0.0. Nel modo di usarlo non cambia nulla.
- **I link web nell'anteprima di un file si aprono nel browser:** un link web (https) nell'anteprima di un file, per esempio uno scritto da un'attività, ora apre la pagina nel browser, mentre gli altri link non fanno nulla. Prima un link poteva caricare il sito dentro la finestra di Tost Work, senza un modo per tornare all'app.
- **Un file in anteprima non cambia l'aspetto di Tost Work:** un file mostrato in un'anteprima non può più cambiare lo stile dell'app intorno a sé o coprirne parti, come la barra laterale o i pulsanti.
- **Log senza il tuo account:** con il debug attivo, i log di un'attività con ChatGPT contenevano l'indirizzo email con cui hai effettuato l'accesso a ChatGPT. Ora i log non conservano più né quello né altri indirizzi email, e scrivono la tua cartella Home come ~. «Esporta i log» oscura anche i log scritti dalle versioni precedenti mentre li mette nello zip.

## 0.0.36-dev

### en

- **Claude works in folders you also use with Claude Code:** a Claude task used to refuse a folder that holds Claude Code's own settings, which every folder you use Claude Code in has. Now the task runs as usual, with the same cards before a file is replaced or deleted. With Claude and with ChatGPT, the settings that Claude Code or Codex keep in the folder are ignored inside Tost Work, so they can't change what the AI may do, and nothing in the folder is changed. This needs Claude Code 2.1.325 or newer; with an older one, the message on the task lists the files and says how to update it, or to move them away.
- **The folder's CLAUDE.md and AGENTS.md are read:** when a project's folder has a CLAUDE.md or AGENTS.md file with instructions for the AI, Claude and ChatGPT read it at the start of every task and follow it, within Tost Work's rules: they still ask before replacing a file and stay in the folder. A change to the file counts from the next message.

### it

- **Claude lavora nelle cartelle che usi anche con Claude Code:** un'attività con Claude rifiutava una cartella con le impostazioni di Claude Code, che ogni cartella in cui usi Claude Code contiene. Ora l'attività parte come sempre, con le stesse schede prima di sostituire o eliminare un file. Con Claude e con ChatGPT, le impostazioni che Claude Code o Codex tengono nella cartella vengono ignorate dentro Tost Work, quindi non possono cambiare quello che l'AI può fare, e nella cartella non cambia niente. Serve Claude Code 2.1.325 o successivo; con una versione più vecchia, il messaggio nell'attività elenca i file e dice come aggiornarlo, oppure come spostarli.
- **Si leggono CLAUDE.md e AGENTS.md della cartella:** quando la cartella di un progetto ha un file CLAUDE.md o AGENTS.md con istruzioni per l'AI, Claude e ChatGPT lo leggono all'inizio di ogni attività e lo seguono, dentro le regole di Tost Work: chiedono comunque prima di sostituire un file e restano nella cartella. Una modifica al file vale dal messaggio successivo.

## 0.0.35-dev

### en

- **"Report this result" starts with nothing chosen:** the card used to open with "Offensive" already selected, so a note alone reported the result as offensive. Now you pick what's wrong first, and the send button stays off, with a line that says why, until you do.
- **The note's limit shows:** past 1,800 characters the card counts them, for example 1,950 / 2,000. When a paste or typing is cut at 2,000, the card says the note was shortened. Before, the extra text vanished without a word.
- **The card stays open after "Write to Anthropic":** your mail app still opens with the email written. The card now shows Anthropic's address and a button that copies the email's text, for when you use webmail or another mail app, or none opened.
- **Setup says more about the AIs:** before you install ChatGPT's or Claude's program, its row says that Tost Work downloads it from OpenAI or Anthropic with their own installer. The "Connect an AI" step and Settings > AI accounts also say what a task sends to the AI, with a link to the privacy notice.

### it

- **"Segnala questo risultato" parte senza niente scelto:** la scheda si apriva con "Offensivo" già selezionato, quindi una nota da sola segnalava il risultato come offensivo. Ora scegli prima cosa non va, e il pulsante per inviare resta spento, con una riga che ne dice il motivo, finché non l'hai fatto.
- **Si vede il limite della nota:** oltre i 1.800 caratteri la scheda li conta, per esempio 1.950 / 2.000. Quando un incolla o la scrittura si ferma a 2.000, la scheda dice che la nota è stata accorciata. Prima il testo in più spariva senza avvisare.
- **La scheda resta aperta dopo "Scrivi ad Anthropic":** la tua app di posta si apre ancora con l'email già scritta. Ora la scheda mostra l'indirizzo di Anthropic e un pulsante che copia il testo dell'email, per quando usi la webmail o un'altra app di posta, o non se n'è aperta nessuna.
- **La configurazione dice di più sulle AI:** prima di installare il programma di ChatGPT o di Claude, la sua riga dice che Tost Work lo scarica da OpenAI o da Anthropic con il loro programma di installazione. Il passo "Collega un'AI" e Impostazioni > Account AI dicono anche che cosa un'attività invia all'AI, con un link all'informativa privacy.

## 0.0.34-dev

### en

- **Report this result:** a task that has run has "Report this result" under its side panel, for something offensive, dangerous or out of place that the AI wrote. For ChatGPT the report goes to OpenAI through ChatGPT itself, with the conversation only if you tick the box. For Claude your mail app opens with an email to Anthropic already written. A task that ran on a course key opens OpenAI's report form or the email to Anthropic. Nothing goes to Tost Work.
- **Line breaks in your message stay:** when you sent a task or a follow-up with several lines, the chat showed it as one run-on line, even though the AI received the line breaks. Now your message looks the way you wrote it, blank lines included.
- **"Maximum" thinking is for Expert:** at Beginner, Intermediate and Advanced the model list offers Low, Medium, High and Very high, and a task never runs on Maximum. If you chose Maximum as an Expert and then lower your level, the picker shows Very high and the task runs on it. At Expert nothing changes.

### it

- **Segnala questo risultato:** un'attività che ha lavorato ha "Segnala questo risultato" sotto il pannello a destra, per qualcosa di offensivo, pericoloso o fuori luogo scritto dall'AI. Per ChatGPT la segnalazione arriva a OpenAI tramite ChatGPT stesso, con la conversazione solo se spunti la casella. Per Claude si apre la tua app di posta con un'email ad Anthropic già scritta. Un'attività che ha usato una chiave del corso apre il modulo di segnalazione di OpenAI o l'email ad Anthropic. A Tost Work non arriva niente.
- **Gli a capo del tuo messaggio restano:** quando inviavi un'attività o una risposta su più righe, la chat le mostrava in una riga sola, anche se l'AI riceveva gli a capo. Ora il messaggio appare come l'hai scritto, righe vuote comprese.
- **Il ragionamento "Massimo" è per Esperto:** a livello Principiante, Intermedio e Avanzato l'elenco dei modelli offre Basso, Medio, Alto e Molto alto, e un'attività non gira mai su Massimo. Se hai scelto Massimo da Esperto e poi abbassi il livello, il selettore mostra Molto alto e l'attività gira su quello. A livello Esperto non cambia nulla.

## 0.0.33-dev

### en

- **A file the task made asks again once the task is done:** in 0.0.32-dev, changing a file the task made never asked. Now the file is the task's own only until the task finishes its answer. After that, its next change to the file asks first with the usual card and keeps a copy, so Restore brings that version back. While the task is waiting for your answer to a question, it doesn't ask.
- **Claude Fable 5.2:** you can pick it from the full list of models, and the lists match the models ChatGPT and Claude offer today.
- **The model picker is filled when you come back to Home:** it shows the models behind Fast, Balanced and Thorough at once instead of after a few seconds, and while it loads it names your pick in full ("Claude Haiku 5.5") rather than showing its id.

### it

- **Un file creato dall'attività chiede di nuovo il permesso quando l'attività ha finito:** nella 0.0.32-dev modificare un file creato dall'attività non chiedeva mai il permesso. Ora il file resta dell'attività solo finché l'attività non ha finito la sua risposta. Dopo, la sua modifica successiva al file chiede prima il permesso con la solita richiesta e tiene una copia, così Ripristina riporta quella versione. Finché l'attività aspetta la tua risposta a una domanda, non chiede nulla.
- **Claude Fable 5.2:** puoi sceglierlo dall'elenco completo dei modelli, e gli elenchi corrispondono ai modelli che ChatGPT e Claude offrono oggi.
- **Il selettore del modello è già pieno quando torni alla Home:** mostra subito i modelli dietro Veloce, Equilibrato e Approfondito invece che dopo qualche secondo, e mentre carica chiama la tua scelta con il nome completo ("Claude Haiku 5.5") invece di mostrarne l'id.

## 0.0.32-dev

### en

- **A file the task made is the task's own:** changing it again no longer asks, and it stays listed as made. Tost Work now sees for itself which files appeared during a task, whatever the AI used to make them.
- **A file you edited is yours again:** if you change a file the task made, in Word for example, the next change by the task asks first and keeps a copy of your version.
- **A copy before a script changes your file:** when the AI changes one of your files with a script or with code, which Tost Work can't read in advance, Tost Work now keeps a copy of your version first, so the file is listed as changed and Restore brings your version back. A change it couldn't see coming at all is still listed, with "No earlier version" under the file.
- **The right answer after a card:** when you answered a card quickly, a sentence the AI wrote just before could stay on screen as the task's answer. Now the answer is what the task did after your choice.
- **Fast, Balanced and Thorough on a plan without their model:** when your ChatGPT plan doesn't have the model one of them uses, it runs the closest one at its own level of thinking. Before, all three ran the same model.

### it

- **Un file creato dall'attività è dell'attività:** modificarlo di nuovo non chiede più il permesso e il file resta tra quelli creati. Ora Tost Work vede da sé quali file sono comparsi durante un'attività, qualunque strumento l'AI abbia usato per crearli.
- **Un file che hai modificato torna tuo:** se cambi un file creato dall'attività, per esempio in Word, la modifica successiva dell'attività chiede prima il permesso e tiene una copia della tua versione.
- **Una copia prima che uno script cambi un tuo file:** quando l'AI cambia uno dei tuoi file con uno script o con del codice, che Tost Work non può leggere in anticipo, ora Tost Work tiene prima una copia della tua versione, quindi il file risulta tra quelli modificati e Ripristina riporta la tua versione. Una modifica che non poteva prevedere in nessun modo compare comunque nell'elenco, con "Nessuna versione precedente" sotto il file.
- **La risposta giusta dopo una richiesta:** se rispondevi in fretta a una richiesta, una frase scritta dall'AI un attimo prima poteva restare sullo schermo come risposta dell'attività. Ora la risposta è ciò che l'attività ha fatto dopo la tua scelta.
- **Veloce, Equilibrato e Approfondito su un piano senza il loro modello:** quando il tuo piano ChatGPT non ha il modello che uno dei tre usa, quello sceglie il più vicino e mantiene il suo livello di ragionamento. Prima tutti e tre usavano lo stesso modello.

## 0.0.31-dev

### en

- **ChatGPT stays inside the task's folder:** a command it runs can no longer write anywhere else on the computer. Tost Work now checks each of its steps itself, so it still asks before a file is replaced or deleted. On Windows this adds about a second to each step.
- **ChatGPT on Windows can create files:** its tasks ran read-only there, and said they couldn't save anything.
- **Documents on Windows:** Word, Excel and PowerPoint files now come out with their content. The AI was shown commands that Windows doesn't understand, so a document could end up empty.
- **A command that replaces a file asks first:** Tost Work asked before the AI edited a file, but not when a command wrote over one. Now both ask and keep a copy.
- **Claude on Windows:** its tasks start now. Claude can't be limited to the task's folder on Windows yet, so Tost Work tells you before you connect it and before its first task.
- **Linux:** before a task, Tost Work checks that the AI's sandbox can start. When something is missing, it shows the commands to install it for your distribution.
- **Folders with their own AI settings:** a folder you received can carry settings for Codex or Claude Code. ChatGPT tasks ignore them, and a Claude task doesn't start in such a folder and names the file.
- **One copy at a time:** opening Tost Work again on Windows or Linux brings its window forward. It used to start a second copy.
- **Installing an AI shows progress:** the button keeps turning while Codex or Claude Code installs.
- **Windows and Linux look:** dropdown lists match the rest of the app, a field has one outline when you type in it, and the empty band above the sidebar is gone.

### it

- **ChatGPT resta nella cartella dell'attività:** un comando che lancia non può più scrivere altrove nel computer. Ora è Tost Work a controllare ogni suo passo, quindi continua a chiedere prima che un file venga sostituito o eliminato. Su Windows ogni passo dura circa un secondo in più.
- **ChatGPT su Windows può creare file:** lì le sue attività lavoravano in sola lettura e dicevano di non poter salvare nulla.
- **Documenti su Windows:** i file Word, Excel e PowerPoint ora escono con il loro contenuto. All'AI venivano mostrati comandi che Windows non capisce, quindi un documento poteva restare vuoto.
- **Un comando che sostituisce un file chiede prima:** Tost Work chiedeva prima che l'AI modificasse un file, ma non quando un comando ci scriveva sopra. Ora chiede in entrambi i casi e tiene una copia.
- **Claude su Windows:** ora le sue attività partono. Su Windows Claude non può ancora essere limitato alla cartella dell'attività, quindi Tost Work te lo dice prima di collegarlo e prima della sua prima attività.
- **Linux:** prima di un'attività Tost Work controlla che il sandbox dell'AI possa partire. Se manca qualcosa, mostra i comandi per installarlo sulla tua distribuzione.
- **Cartelle con impostazioni proprie per le AI:** una cartella ricevuta da altri può contenere impostazioni per Codex o Claude Code. Le attività con ChatGPT le ignorano, mentre un'attività con Claude non parte in una cartella così e indica il file.
- **Una sola copia alla volta:** riaprire Tost Work su Windows o Linux porta la sua finestra in primo piano. Prima partiva una seconda copia.
- **L'installazione di un'AI mostra che sta lavorando:** il pulsante continua a girare mentre Codex o Claude Code si installa.
- **Aspetto su Windows e Linux:** gli elenchi a discesa hanno lo stile del resto dell'app, un campo ha un solo contorno mentre scrivi e la fascia vuota sopra la barra laterale non c'è più.

## 0.0.30-dev

### en

- **Windows and Linux:** Tost Work now comes as a Windows installer and a Linux AppImage too, next to the Mac app. Neither is signed yet, so Windows asks for one extra click the first time: More info, then Run anyway.

### it

- **Windows e Linux:** Tost Work ora c'è anche come programma di installazione per Windows e come AppImage per Linux, oltre all'app per Mac. Nessuno dei due è ancora firmato, quindi la prima volta Windows chiede un clic in più: Ulteriori informazioni, poi Esegui comunque.

## 0.0.29-dev

### en

- **The welcome card after every update:** each new test version greets you once, so you know it arrived. It now says "test build", which no longer sounds like a trial.
- **Problem reports carry what happened:** test builds keep an events log, with no task text and no file names, and Report a problem puts it in the form for you. The form's System field is filled in too.
- **Jobs:** the columns read "Next run" and "Last run", with one line under their names.

### it

- **La scheda di benvenuto a ogni aggiornamento:** ogni nuova versione di test ti saluta una volta, così sai che è arrivata. Ora dice «versione di test», che non suona più come una prova gratuita.
- **Le segnalazioni portano cosa è successo:** le versioni di test tengono un registro degli eventi, senza i testi delle attività né i nomi dei file, e Segnala un problema lo mette nel modulo per te. Anche il campo Sistema del modulo è già compilato.
- **Lavori pianificati:** le colonne si chiamano «Prossima esecuzione» e «Ultima esecuzione», con una sola linea sotto i loro nomi.

## 0.0.28-dev

### en

- **A welcome for testers:** the first time you reach Home in a test build, a card says what to expect and how to report a problem, signed by Tost. It shows once per stage.
- **Report a problem:** in Settings, above What's new, and in the Help menu. It opens GitHub's bug form with the version and the system already filled in, and can export the logs.
- **Pages line up:** every page starts at the left, so the titles of Projects, Jobs and the Board sit in the same place, in any view and at any window size.
- **Keyboard focus rings whole:** recent tasks, their … button, skills, the file tabs and the task box now show the full ring when you move with Tab.
- **What a task asks, on the board:** a row says it in one line. Open the row and the side panel has the choices, and answers a single question in place.
- **Jobs as a table:** the list has column names, which stay in view as it scrolls.
- **Text size preview:** Piccolo, Normale and Grande show their names at the size they give.
- **Setup stays put:** the name, the steps and the title no longer move between steps, and each step starts with the focus on its title.
- **Skill attachments:** the files a skill brings along are now called that.

### it

- **Un benvenuto per chi prova l'app:** la prima volta che arrivi alla Home in una versione di prova, una scheda dice cosa aspettarti e come segnalare un problema, con la firma di Tost. Compare una volta per fase.
- **Segnala un problema:** nelle Impostazioni, sopra Novità, e nel menu Aiuto. Apre il modulo per i problemi su GitHub con la versione e il sistema già scritti, e può esportare i log.
- **Pagine allineate:** ogni pagina parte da sinistra, così i titoli di Progetti, Lavori pianificati e Bacheca stanno nello stesso punto, in ogni vista e con qualsiasi larghezza della finestra.
- **Bordo di selezione intero:** le attività recenti, il loro pulsante …, le skill, le schede dei file e la casella dell'attività mostrano tutto il bordo quando ti sposti con Tab.
- **Cosa chiede un'attività, nella bacheca:** la riga lo dice in una frase. Apri la riga e il pannello laterale ha le scelte, e risponde lì a una domanda singola.
- **Lavori pianificati come tabella:** l'elenco ha i nomi delle colonne, che restano visibili mentre scorre.
- **Anteprima della dimensione del testo:** Piccolo, Normale e Grande mostrano il loro nome alla dimensione che danno.
- **La configurazione resta ferma:** il nome, i passi e il titolo non si spostano più da un passo all'altro, e ogni passo parte con il cursore sul titolo.
- **Allegati della skill:** i file che una skill porta con sé ora si chiamano così.

## 0.0.27-dev

### en

- **The selected item stands out:** in the sidebar, Settings, the board and every toggle, the selected item sits on a light raised card, as the selected tab does in Safari.
- **Fewer text sizes:** the app uses ten sizes instead of nineteen. Sizes that were half a pixel apart now match, and no text got smaller.
- **Bigger switches**, and in dark mode the edges of fields you type into are easier to see.
- **The board lines up** with Projects and Jobs, and stays centred with them in a wide window.
- **Quitting with one task working** now says "it stops" instead of "they stop".
- **Save a copy** opens in the folder where you last saved one, even after a restart.

### it

- **L'elemento scelto si vede meglio:** nella barra laterale, nelle Impostazioni, nella bacheca e in ogni selettore, l'elemento scelto sta su una scheda chiara in rilievo, come la scheda attiva in Safari.
- **Meno dimensioni di testo:** l'app ne usa dieci invece di diciannove. Le dimensioni che differivano di mezzo pixel ora coincidono, e nessun testo è diventato più piccolo.
- **Interruttori più grandi**, e nel tema scuro i bordi dei campi in cui scrivi si vedono meglio.
- **La bacheca è allineata** a Progetti e Lavori pianificati, e in una finestra larga resta centrata come loro.
- **Uscire con un'attività in corso** ora dice «si interrompe» invece di «si interrompono».
- **Salva una copia** si apre nella cartella dove hai salvato l'ultima volta, anche dopo un riavvio.

## 0.0.26-dev

### en

- **Write while the AI works:** the task box stays open during a turn, so you can write your next message and attach files. Send turns on when the turn ends.
- **Quitting and saving in the app's own card:** quitting while a task works, and saving a copy over a file that's already in the folder, now ask in the same card as every other question. Saving offers "Keep both", "Replace" and "Cancel".
- **Don't save on the board too:** a board row or card that asks to replace a file has the same three choices as the task screen. In a narrow window the buttons wrap instead of overlapping.
- **Easier to read:** secondary text, placeholders and your initial in the sidebar have more contrast, small buttons are a little bigger, and macOS "Increase contrast" now makes the app's secondary text and lines stronger.
- **Keyboard:** Tab stays inside a question card until you answer it, and ⌘K doesn't open the search on top of it.
- **Tasks stored a new way:** the first start converts your tasks, after keeping a copy of the old database next to it.

### it

- **Scrivi mentre l'AI lavora:** la casella resta aperta durante un turno, così puoi scrivere il messaggio successivo e allegare file. Invia si attiva quando il turno finisce.
- **Uscire e salvare nella scheda dell'app:** uscire mentre un'attività lavora, e salvare una copia sopra un file che c'è già nella cartella, ora chiedono nella stessa scheda di tutte le altre domande. Il salvataggio offre «Tienili tutti e due», «Sostituisci» e «Annulla».
- **Non salvare anche nella bacheca:** una riga o una scheda della bacheca che chiede di sostituire un file ha le stesse tre scelte della schermata dell'attività. In una finestra stretta i pulsanti vanno a capo invece di sovrapporsi.
- **Più leggibile:** il testo secondario, i testi di esempio nei campi e la tua iniziale nella barra laterale hanno più contrasto, i pulsanti piccoli sono un po' più grandi, e «Aumenta contrasto» di macOS ora rende più marcati il testo secondario e le linee dell'app.
- **Tastiera:** Tab resta nella scheda di una domanda finché non rispondi, e ⌘K non apre la ricerca sopra di essa.
- **Attività salvate in un modo nuovo:** al primo avvio l'app converte le tue attività, dopo aver tenuto una copia del vecchio database accanto.

## 0.0.25-dev

### en

- **Signed and notarized:** the app now carries an Apple Developer ID signature and Apple's notarization, so it opens straight away. No more Open Anyway in Privacy & Security.
- **Don't save:** when the AI wants to replace a file, you can now turn it down altogether. The file stays as it is and the AI saves nothing in its place, not even under a new name.
- **Long file lists:** the side panel shows the first five files a task made, then "Show all". A task that made many files no longer pushes everything else out of sight.
- **Replies in your language:** the AI answers in the language you write in, not the app's. Until you've written something, it uses the app's language.
- **Balanced on ChatGPT:** back to GPT-6.1 Terra at medium reasoning. High barely thought more, and the early stops it was meant to fix came from elsewhere.
- **File tabs:** a mouse wheel moves the tabs above the preview smoothly. A page scroll that passes over them keeps scrolling the page.

### it

- **Firmata e notarizzata:** l'app ora ha la firma Apple Developer ID e la notarizzazione di Apple, quindi si apre subito. Non serve più «Apri comunque» in Privacy e sicurezza.
- **Non salvare:** quando l'AI vuole sostituire un file, ora puoi rifiutare del tutto. Il file resta com'è e l'AI non salva niente al suo posto, nemmeno con un altro nome.
- **Elenchi lunghi di file:** il pannello laterale mostra i primi cinque file creati dall'attività, poi "Mostra tutti". Un'attività che crea molti file non nasconde più il resto.
- **Risposte nella tua lingua:** l'AI risponde nella lingua in cui scrivi, non in quella dell'app. Finché non hai scritto niente, usa la lingua dell'app.
- **Equilibrato su ChatGPT:** torna a GPT-6.1 Terra con ragionamento medio. Con quello alto ragionava appena di più, e le interruzioni che doveva evitare dipendevano da altro.
- **Schede dei file:** la rotellina del mouse fa scorrere in modo fluido le schede sopra l'anteprima. Se stai scorrendo la pagina e passi sopra le schede, continua a scorrere la pagina.

## 0.0.24-dev

### en

- **Drag and paste files:** drop files anywhere on the window, or paste them with ⌘V, to attach them. A copied screenshot attaches too.
- **Files without a message:** you can send files with no text, as in a chat app. The AI looks at them and asks what you'd like done, unless the conversation already says.
- **Attach opens where you left off:** the + button opens the folder you last picked files from with it.
- **Worked for:** when the AI finishes, what it did on the way folds into one line, "Worked for 2 min 35 s". Open it to see the steps, the activity and the questions you answered. The time leaves out the time it waited for your answers.
- **Balanced on ChatGPT:** it now runs GPT-6.1 Terra at high reasoning instead of medium, which stopped before the work was done.
- **Finished tasks open at the end:** opening a task that's done shows its last answer and its files, not the top.
- **Open questions:** after you answer one question in a round, the cursor moves to the next question's box when that one has no options.
- **Changed files:** the side panel says "Changed by this task" when the AI only edited files that were there, and "Made and changed" when it did both.
- **What's new in Settings:** a "What's new" item sits just above About in the Settings list.
- **Long briefs on Home:** the box stops growing after about eight lines and scrolls, so the greeting stays put.
- **File tabs:** a mouse wheel scrolls the tabs above the preview, not only a trackpad.

### it

- **Trascina e incolla i file:** trascina i file in un punto qualsiasi della finestra, o incollali con ⌘V, per allegarli. Si allega anche uno screenshot copiato.
- **File senza messaggio:** puoi mandare file senza scrivere niente, come in una chat. L'AI li guarda e ti chiede cosa vuoi farne, se non lo dice già la conversazione.
- **Allega riparte da dove eri:** il pulsante + apre la cartella da cui hai scelto i file l'ultima volta con lo stesso pulsante.
- **Ha lavorato per:** quando l'AI finisce, quello che ha fatto per arrivarci si chiude in una riga, "Ha lavorato per 2 min 35 s". Aprila per vedere i passaggi, le attività e le domande a cui hai risposto. Il tempo non conta l'attesa delle tue risposte.
- **Equilibrato su ChatGPT:** ora usa GPT-6.1 Terra con ragionamento alto invece che medio, che si fermava prima di finire il lavoro.
- **Le attività finite si aprono in fondo:** aprire un'attività conclusa mostra l'ultima risposta e i file, non l'inizio.
- **Domande aperte:** dopo aver risposto a una domanda di un giro, il cursore passa nella casella della domanda successiva quando questa non ha opzioni.
- **File modificati:** il pannello laterale dice "Modificati da questa attività" quando l'AI ha solo cambiato file che c'erano già, e "Creati e modificati" quando ha fatto entrambe le cose.
- **Novità nelle Impostazioni:** la voce "Novità" è nella lista delle Impostazioni, subito sopra Informazioni.
- **Richieste lunghe nella Home:** la casella smette di crescere dopo circa otto righe e scorre, così il saluto resta al suo posto.
- **Schede dei file:** anche la rotella del mouse fa scorrere le schede sopra l'anteprima, non solo il trackpad.

## 0.0.23-dev

### en

- **Version names:** builds now say their stage after the number. This one is "0.0.23 dev", the alphas will be "0.1.0 alpha" to "0.5.0 alpha", then come the betas and 1.0.0. What's new lists only the versions of the same stage.
- **Recent tasks:** the sidebar heading is now "Recent tasks".
- **About:** the line under the name reads "AI that works with you."
- **The model of older tasks:** a task from before the choices were kept shows the choice its model matches, or "Custom", instead of "Model".
- **No more stray lines:** clicking a task and then pressing a key such as Shift no longer draws a black line around it, and neither does answering a question. The outline shows only when you move with Tab or the arrow keys.
- **Scheduled jobs:** the columns use the whole width, so the last run's file name isn't cut short.
- **The AI finishes what you ask:** it does the whole request before it stops, instead of stopping halfway to list what's left. It still stops to ask you something or to ask before replacing a file.
- **Follow-ups:** while the AI works on a follow-up, the preview of the earlier result is hidden, and it comes back when the work ends.
- **Replaced files:** a file the AI replaced takes two lines in the side panel, with "Earlier version" under its name and Restore beside it.
- **File tabs:** when the files don't all fit above the preview, the tabs fade out at the edge instead of being cut off.

### it

- **Nomi delle versioni:** le build ora dicono la loro fase dopo il numero. Questa è "0.0.23 dev", le alpha saranno da "0.1.0 alpha" a "0.5.0 alpha", poi arriveranno le beta e la 1.0.0. Le novità elencano solo le versioni della stessa fase.
- **Attività recenti:** il titolo nella barra laterale ora è "Attività recenti".
- **Informazioni:** la riga sotto il nome dice "L'AI che lavora con te."
- **Il modello delle attività più vecchie:** un'attività di prima che le scelte venissero salvate mostra la scelta a cui corrisponde il suo modello, oppure "Personalizzato", invece di "Modello".
- **Niente più righe strane:** cliccare un'attività e poi premere un tasto come Maiusc non disegna più una riga nera intorno, e nemmeno rispondere a una domanda. Il contorno compare solo quando ti sposti con Tab o con le frecce.
- **Lavori pianificati:** le colonne usano tutta la larghezza, così il nome del file dell'ultima esecuzione non viene tagliato.
- **L'AI finisce quello che chiedi:** fa tutta la richiesta prima di fermarsi, invece di fermarsi a metà per elencare quello che manca. Si ferma ancora per farti una domanda o per chiederti prima di sostituire un file.
- **Richieste successive:** mentre l'AI lavora a una nuova richiesta, l'anteprima del risultato precedente è nascosta e torna quando il lavoro finisce.
- **File sostituiti:** un file che l'AI ha sostituito occupa due righe nel pannello laterale, con "Versione precedente" sotto il nome e Ripristina accanto.
- **Schede dei file:** quando i file non stanno tutti sopra l'anteprima, le schede sfumano sul bordo invece di essere tagliate.

## 0.0.22-dev

### en

- **Open questions:** when the AI needs your own words, such as a description or a list, its question comes with no options, just a box to write your answer in. It still counts as waiting for you and notifies you.
- **A friendlier tone:** the AI talks to you informally and asks every question it has in one round, in the question card instead of in a message.
- **Drafts:** "To do" on Home and the Board is now called "Drafts", like the tooltip in Recent.
- **Stopped tasks in Recent:** a stopped task, including one interrupted when Tost Work closed, shows a grey square, and a failed one shows a red warning.
- **The model in the side panel:** the row's title is the choice, such as "Balanced", with the model and reasoning level under it.
- **Lighter Claude tasks:** Claude no longer gets the tools Tost Work never uses, so a task sends about 40% fewer tokens and uses less of your plan. ChatGPT's apps and plugins are off in tasks too.
- **About:** it sits at the bottom of the Settings list, apart from the settings.

### it

- **Domande aperte:** quando l'AI ha bisogno di parole tue, come una descrizione o un elenco, la domanda arriva senza opzioni, solo con una casella dove scrivere la risposta. L'attività risulta comunque in attesa di te e ti avvisa.
- **Un tono più amichevole:** l'AI ti dà del tu e fa tutte le domande che ha in un solo giro, nella scheda delle domande invece che in un messaggio.
- **Bozze:** "Da fare" nella Home e nella Bacheca ora si chiama "Bozze", come nel suggerimento di Recenti.
- **Attività interrotte in Recenti:** un'attività interrotta, anche quando si è fermata perché hai chiuso Tost Work, mostra un quadrato grigio, e una non riuscita mostra un avviso rosso.
- **Il modello nel pannello laterale:** il titolo della riga è la scelta, per esempio "Equilibrato", con sotto il modello e il livello di ragionamento.
- **Attività con Claude più leggere:** Claude non riceve più gli strumenti che Tost Work non usa mai, quindi un'attività manda circa il 40% di token in meno e consuma meno del tuo abbonamento. Anche le app e i plugin di ChatGPT sono spenti nelle attività.
- **Informazioni:** sta in fondo all'elenco di Impostazioni, separata dalle impostazioni.

## 0.0.21-dev

### en

- **What to check stands out:** in Recent, a task waiting for you to look at it has an amber dot. The check mark is for tasks you've already checked. A task saved for later is called a draft.
- **The model behind each task:** a task's side panel says which choice and model it ran on, such as "Balanced · GPT-6.1 Terra · medium", or "Custom" for a model picked from the list. Under the task box, every level now sees the model behind each choice.
- **Model list:** it opens below the task box every time, the Reasoning row stays in view, and the full list shows only the newest model of each family.
- **What you were typing stays:** text and files typed in a task are still there after you open another task and come back.
- **About:** now the last item in the Settings list.
- **Export logs:** at the Expert level, Settings saves the app log, the task logs and a summary of the app's state in one zip, ready to send. Keys are masked everywhere, and the summary leaves out your name, notes and emails. The task logs keep what your tasks read and wrote, so look before you send it to someone.
- **Command output:** when the AI reads back a long command's output, the step says "Reading a command's output" instead of a file name made of random letters.
- **Helpers in debug mode:** the steps a helper takes show under its "Handing off" line, and the log also keeps everything the AI's command-line tool prints.
- **Small fixes:** the copy button and the time line up with the message, and Settings rows wrap instead of squeezing with large text.

### it

- **Quello da vedere si nota:** in Recenti, un'attività che aspetta che tu la guardi ha un pallino ambra. La spunta resta per le attività che hai già controllato. Un'attività salvata per dopo si chiama bozza.
- **Il modello di ogni attività:** il pannello laterale di un'attività dice con quale scelta e quale modello ha lavorato, per esempio "Equilibrato · GPT-6.1 Terra · medio", oppure "Personalizzato" per un modello scelto dall'elenco. Sotto la casella, ogni livello ora vede il modello dietro ogni scelta.
- **Elenco dei modelli:** si apre sempre sotto la casella, la riga del ragionamento resta in vista e l'elenco completo mostra solo il modello più recente di ogni famiglia.
- **Quello che scrivi resta:** il testo e i file che hai messo in un'attività ci sono ancora quando apri un'altra attività e torni indietro.
- **Informazioni:** ora è l'ultima voce dell'elenco di Impostazioni.
- **Esporta i log:** al livello Esperto, Impostazioni salva in un unico zip il log dell'app, i log delle attività e un riepilogo dello stato dell'app, pronto da inviare. Le chiavi sono nascoste ovunque, e il riepilogo non contiene il tuo nome, le note e le email. I log delle attività contengono quello che le attività hanno letto e scritto, quindi dai un'occhiata prima di mandarlo a qualcuno.
- **Risultato dei comandi:** quando l'AI rilegge il risultato lungo di un comando, il passaggio dice "Leggo il risultato di un comando" invece di un nome di file fatto di lettere a caso.
- **Aiutanti in modalità debug:** i passaggi di un aiutante compaiono sotto la sua riga "Delego", e il log tiene anche tutto quello che scrive lo strumento a riga di comando dell'AI.
- **Piccole correzioni:** il pulsante per copiare e l'orario sono allineati al messaggio, e con il testo grande le righe di Impostazioni vanno a capo invece di schiacciarsi.

## 0.0.20-dev

### en

- **Choose how the AI works:** under the task box, pick Fast, Balanced or Thorough, each with a line saying when it fits. "Choose the model…" opens the full list of AIs, models and reasoning levels. From the Advanced level, each choice also names the model behind it. Your last pick stays for the next task.
- **Recent:** each task's state is a small icon: a hand when it needs you, a turning ring while it works, a check when it's done and waiting for you to look, a dashed circle when it's saved for later. On hover the ⋯ button takes the icon's place, and the row's tooltip says the state in words.
- **Message times:** every message, yours and the AI's, shows when it was sent, beside its copy button.
- **About:** a page with the version, what's new, credits and licences, and a way to send feedback. Settings and the app menu open it.
- **Errors in Italian:** the messages that used to appear in English now follow the app's language.
- **Small windows:** Settings, a skill's page, a project's page, a task's file and quick edit no longer get squeezed or cut off in a small window or with large text.
- **ChatGPT's helpers:** while ChatGPT waits for work it handed off, the task says so.

### it

- **Scegli come lavora l'AI:** sotto la casella scegli Veloce, Equilibrato o Approfondito, ognuno con una riga che dice quando conviene. "Scegli il modello…" apre l'elenco completo di AI, modelli e livelli di ragionamento. Dal livello Avanzato, sotto ogni scelta compare anche il modello. L'ultima scelta resta per l'attività successiva.
- **Recenti:** lo stato di ogni attività è una piccola icona: una mano quando tocca a te, un cerchio che gira mentre lavora, una spunta quando è finita e aspetta che la guardi, un cerchio tratteggiato quando è salvata per dopo. Al passaggio del mouse il pulsante ⋯ prende il posto dell'icona, e il suggerimento della riga dice lo stato a parole.
- **Orari dei messaggi:** ogni messaggio, tuo e dell'AI, mostra quando è stato inviato, accanto al pulsante per copiarlo.
- **Informazioni:** una pagina con la versione, le novità, i crediti e le licenze, e un modo per inviare un feedback. Si apre da Impostazioni e dal menu dell'app.
- **Errori in italiano:** i messaggi che comparivano in inglese ora seguono la lingua dell'app.
- **Finestre piccole:** Impostazioni, la pagina di una skill, quella di un progetto, il file di un'attività e la modifica veloce non vengono più schiacciati o tagliati in una finestra piccola o con il testo grande.
- **Aiutanti di ChatGPT:** mentre ChatGPT aspetta il lavoro che ha delegato, l'attività lo dice.

## 0.0.19-dev

### en

- **Debug mode:** at the Expert level, Settings has an Advanced section with "Show technical details and debug". Once it is on, it stays on at any level. Each step a task took opens to show the command, its output and the thinking before it, and the top of a task shows which AI, model and session it used. The task menu can open or copy the task's log, and Settings opens the app's own log. Keys are masked, and nothing is sent anywhere.
- **Claude waits for its work:** it no longer leaves a command running in the background and ends the task. Work it hands to a helper shows as "Handing off", with what the helper writes.
- **Right-click in text fields:** Cut, Copy, Paste and Select all.
- **Recent:** the tag is back at the right edge. On hover the ⋯ button comes on top, and the tag fades under it.
- **Wording:** the task menu says "Mark as checked" and "Mark to check" again.
- **Running cards:** the dashed border is darker.

### it

- **Modalità debug:** al livello Esperto, in Impostazioni c'è la sezione Avanzate con "Mostra dettagli tecnici e debug". Una volta attivata, resta attiva a qualunque livello. Ogni riga di "Cosa ha fatto" si apre e mostra il comando, il suo risultato e il ragionamento che lo precede, e in cima a un'attività si vede quale AI, quale modello e quale sessione ha usato. Il menu dell'attività può aprire o copiare il log, e Impostazioni apre il log dell'app. Le chiavi sono nascoste e non viene inviato nulla.
- **Claude aspetta il suo lavoro:** non lascia più un comando in esecuzione in background chiudendo l'attività. Il lavoro affidato a un aiutante compare come "Delego", con quello che scrive l'aiutante.
- **Clic destro nei campi di testo:** Taglia, Copia, Incolla e Seleziona tutto.
- **Recenti:** l'etichetta è tornata sul bordo destro. Al passaggio del mouse compare sopra il pulsante ⋯, e l'etichetta sfuma sotto di esso.
- **Diciture:** il menu dell'attività dice di nuovo "Segna come controllata" e "Segna da controllare".
- **Schede in corso:** il bordo tratteggiato è più scuro.
