# Collegare ChatGPT, Claude o la chiave del corso

Tost Work non ha un'AI propria: utilizza il tuo abbonamento ChatGPT o Claude, oppure una chiave API fornita dal docente di un corso. Ne basta una, da collegare durante la configurazione iniziale o in seguito da **Account AI** nelle Impostazioni.

[Apri Account AI](app:settings-accounts)

## Con un abbonamento {#plan}

Per ChatGPT serve un piano Plus o Pro, mentre per Claude serve un piano Pro o Max.

1. **Installa il programma dell'AI, se manca**

   Tost Work usa ChatGPT tramite Codex (il programma di OpenAI) e Claude tramite Claude Code (il programma di Anthropic). Se nella riga compare **Installa Codex** o **Installa Claude Code**, cliccalo e attendi uno o due minuti.

   {windows} Prima di installare o collegare Claude compare un avviso che spiega che su Windows Claude non è limitato alla cartella dell'attività. Leggi [cosa cambia da un sistema all'altro](touch.md#systems), poi clicca su **Continua** o **Annulla**.

2. **Clicca su Accedi**

   Il browser apre la pagina di accesso di OpenAI o di Anthropic. Se non si apre in automatico, clicca su **Apri pagina di accesso**.

3. **Completa l'accesso nel browser**

   Se la pagina mostra un codice, incollalo nel campo in Tost Work e clicca su **Invia codice**. A operazione conclusa, nella riga compare **Collegato**.

L'accesso va eseguito dentro Tost Work anche se usi già Codex o Claude Code sul tuo computer.

## Con la chiave del corso {#key}

1. **Incolla la chiave**

   Vai alla riga **Chiave API del corso** e incolla una chiave OpenAI o Anthropic (inizia con sk-).

2. **Clicca su Usa chiave**

   La riga mostra il fornitore e gli ultimi quattro caratteri della chiave. Tost Work la conserva cifrata sul tuo computer.

   {linux} Se il sistema non dispone di un archivio sicuro per le chiavi, Tost Work la conserva solo finché l'app resta aperta e dovrai incollarla di nuovo alla riapertura.

3. **Verifica che il programma sia installato**

   Una chiave OpenAI richiede Codex, una chiave Anthropic richiede Claude Code. Se nella riga dell'abbonamento ChatGPT o Claude compare ancora il pulsante di installazione, cliccalo. Non serve accedere con un abbonamento.

I costi generati con la chiave vengono addebitati sull'account a cui appartiene. A corso concluso, clicca su **Rimuovi** per eliminarla da Tost Work.

## Se colleghi più di un'AI {#default}

**Veloce**, **Equilibrato** e **Approfondito** usano l'**AI predefinita** scelta in fondo alla pagina (all'inizio è l'ultima che hai collegato). Se per un'attività selezioni un modello specifico, le attività successive mantengono quel modello finché non torni alle tre scelte. Ogni progetto può avere [una propria AI](models.md#project) per le nuove attività. Per i dettagli vedi [Veloce, Equilibrato o Approfondito](models.md).

## Se qualcosa non funziona {#cant}

- **L'installazione non riesce.** La riga indica il motivo (ad esempio assenza di connessione o spazio su disco insufficiente) e mostra il comando per installare il programma da Terminale. Al termine, clicca su **Controlla di nuovo**.
- **L'accesso è scaduto.** La riga ti avvisa e mostra di nuovo **Accedi**.
- **La chiave non viene accettata.** Verifica di averla copiata intera. Tost Work controlla solo il formato: se la chiave è scaduta o revocata, l'errore compare alla prima attività.
- **Vuoi scollegare un account.** Clicca su **Esci** nella sua riga. Tutte le attività già svolte restano salvate.

## Continua con {#next}

- [La tua prima attività](first.md)
- [Veloce, Equilibrato o Approfondito](models.md)
- [Cosa viene inviato all'AI](sent.md)
