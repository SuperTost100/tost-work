# Collegare ChatGPT, Claude o la chiave del corso

Tost Work non ha un'AI sua. Usa l'abbonamento ChatGPT o Claude che hai già, oppure la chiave che ti dà il docente di un corso. Ne basta uno, e lo colleghi durante la configurazione iniziale o più tardi in Impostazioni, sotto **Account AI**.

[Apri Account AI](app:settings-accounts)

## Con un abbonamento {#plan}

Per ChatGPT serve un piano Plus o Pro, per Claude un piano Pro o Max.

1. **Installa il programma dell'AI, se manca**

   Tost Work usa ChatGPT tramite Codex, il programma di OpenAI, e Claude tramite Claude Code, il programma di Anthropic. Se nella riga c'è **Installa Codex** o **Installa Claude Code**, premilo e aspetta: ci vuole un minuto o due.

   {windows} Prima di installare o collegare Claude compare un avviso, perché su Windows Claude non è limitato alla cartella dell'attività. Leggi [cosa cambia da un sistema all'altro](touch.md#systems), poi premi **Continua** o **Annulla**.

2. **Premi Accedi**

   Si apre nel browser la pagina di OpenAI o di Anthropic. Se non si apre, premi **Apri la pagina di accesso**.

3. **Completa l'accesso nel browser**

   Se la pagina ti dà un codice, incollalo nel campo che compare in Tost Work e premi **Invia il codice**. Quando è fatta, nella riga c'è scritto **Collegato**.

L'accesso va fatto dentro Tost Work anche se usi già Codex o Claude Code per conto tuo.

## Con la chiave del corso {#key}

1. **Incolla la chiave**

   Il campo è nella riga **Chiave API del corso**. Una chiave di OpenAI o di Anthropic inizia con sk-.

2. **Premi Usa la chiave**

   La riga mostra di chi è la chiave e i suoi ultimi quattro caratteri. Tost Work la tiene cifrata su questo computer.

   {linux} Se il computer non ha un archivio sicuro per le chiavi, Tost Work la tiene solo finché resta aperto, e poi va incollata di nuovo.

3. **Controlla che ci sia il programma**

   Una chiave di OpenAI ha bisogno di Codex, una di Anthropic di Claude Code. Se nella riga di quell'AI c'è ancora il pulsante per installarlo, premilo. L'accesso con l'abbonamento invece non serve.

Quello che fai con la chiave viene addebitato sul conto a cui appartiene la chiave. A corso finito la togli con **Rimuovi**.

## Se ne colleghi più di una {#default}

**Veloce**, **Equilibrato** e **Approfondito** usano l'**AI predefinita**, che scegli in fondo alla stessa pagina. All'inizio è l'ultima che hai collegato. Se per un'attività hai scelto un modello preciso, le successive tengono quello finché non torni alle tre scelte. Un progetto può avere [la sua AI](models.md#project), e le sue attività nuove usano quella. Per usarne un'altra in una sola attività o in un progetto, leggi [Veloce, Equilibrato o Approfondito](models.md).

## Quando non si riesce {#cant}

- **Il programma non si installa.** La riga dice perché, per esempio che manca internet o lo spazio sul disco, e mostra un comando per installarlo dal Terminale. Dopo, premi **Controlla di nuovo**.
- **L'accesso è scaduto.** La riga lo dice e mostra di nuovo **Accedi**.
- **La chiave non viene accettata.** Controlla di averla copiata tutta. Tost Work ne guarda solo la forma: se è scaduta o annullata, lo scopri alla prima attività.
- **Vuoi togliere un account.** Premi **Esci** nella sua riga. Le attività già fatte restano.

## Continua con {#next}

- [La tua prima attività](first.md)
- [Veloce, Equilibrato o Approfondito](models.md)
- [Cosa viene inviato all'AI](sent.md)
