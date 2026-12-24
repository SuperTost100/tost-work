# Pianificare un lavoro automatico

Un lavoro pianificato esegue un'attività in automatico secondo un calendario, ad esempio ogni lunedì mattina o il primo giorno del mese. Tost Work lo avvia in orario e salva i risultati nella cartella del progetto.

[Apri Lavori pianificati](app:jobs)

1. **Clicca su Nuovo lavoro**

   Lo trovi in alto a destra in **Lavori pianificati**. Serve almeno un progetto, perché ogni lavoro agisce nella cartella di un progetto. Clicca su **Avanti** per passare da un passaggio all'altro.

2. **Cosa**

   Dai un nome al lavoro, scegli il progetto e scrivi la richiesta in **Cosa fare ogni volta**, come per una normale attività. Includi tutti i dettagli utili, perché di solito non sarai davanti allo schermo quando parte.

3. **Quando**

   Scegli la frequenza (ogni giorno, giorni feriali da lunedì a venerdì, ogni settimana o ogni mese) e imposta l'orario. Decidi anche cosa fare se il computer è spento a quell'ora: eseguire alla riaccensione oppure aspettare la volta successiva.

4. **Risultato**

   Scegli la cartella di destinazione. Di default ogni esecuzione salva file nuovi con la data nel nome, lasciando intatti i risultati precedenti, a meno che in **Cosa fare ogni volta** tu non indichi un altro schema di nomi o chieda di aggiornare lo stesso file.

5. **Prova**

   Clicca su **Salva ed esegui ora** per testare subito il lavoro una volta senza alterarne il calendario. L'esecuzione compare in **Attività recenti** come una normale attività. Concludi cliccando su **Salva lavoro**.

> **Consiglio:** i lavori pianificati partono solo se Tost Work è aperto. Attiva l'avvio automatico in **Notifiche e avvio** nelle Impostazioni per non perdere le esecuzioni.

## Modificare, saltare o disattivare un lavoro {#manage}

- Clicca su un lavoro nell'elenco per modificarlo o eliminarlo. Eliminando un lavoro, le attività già eseguite vengono conservate.
- **Salta una volta** salta solo la prossima esecuzione prevista.
- L'interruttore a destra disattiva il lavoro finché non lo riattivi.
- **Ultima esecuzione** mostra l'esito più recente; cliccandolo apri l'attività corrispondente.

## Cosa conviene sapere {#limits}

- **Un lavoro può fermarsi ad attenderti.** Ti fa una domanda solo se non può proseguire senza una tua risposta, oppure ti chiede conferma prima di [sostituire o eliminare un file esistente](approve.md) (salvo [alcune eccezioni](approve.md#notasked)). Finché non rispondi, le esecuzioni successive vengono saltate.
- **Usa l'AI del progetto.** Se il progetto segue la scelta dell'app, il lavoro usa **Equilibrato** con l'[AI predefinita](connect.md#default).
- **Il giorno 31** nei mesi più corti viene eseguito l'ultimo giorno del mese.
- **Lavori pianificati non compare nella barra laterale.** È visibile dal livello **Intermedio** in su, oppure puoi [attivare solo questa sezione](window.md#levels).

## Continua con {#next}

- [Se il computer è spento all'ora di un lavoro](missed.md)
- [Creare una skill](skill.md)
