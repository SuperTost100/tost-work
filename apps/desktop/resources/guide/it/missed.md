# Se il computer è spento all'ora di un lavoro

Un lavoro pianificato parte solo se il computer è acceso e Tost Work è aperto (anche con la finestra chiusa). Se il computer era spento o in sospensione, oppure Tost Work era chiuso, si applica la regola scelta per le esecuzioni mancate.

## Le due opzioni {#choice}

- **Esegui alla riaccensione**: avvia il lavoro appena il computer e Tost Work tornano attivi. Se sono saltate più esecuzioni, il lavoro parte una sola volta.
- **Aspetta la volta successiva**: salta quell'esecuzione e in **Ultima esecuzione** mostra **saltato (computer spento)**. Se non sono passati più di cinque minuti dall'orario previsto, il lavoro parte comunque.

Per i nuovi lavori l'opzione predefinita è **Esegui alla riaccensione**. Per cambiarla:

1. **Apri il lavoro**

   Cliccalo in **Lavori pianificati**.

   [Apri Lavori pianificati](app:jobs)

2. **Vai al passaggio Quando**

   Scegli l'opzione sotto **Se il computer è spento**.

3. **Clicca su Salva**

   La modifica vale dalla prossima esecuzione prevista.

## Assicurarti che i lavori partano in orario {#ontime}

- Scegli orari in cui il computer è solitamente acceso.
- In **Notifiche e avvio**, attiva **Apri Tost Work all'accesso**.
- {mac} Mantieni attiva **Resta nella barra dei menu alla chiusura della finestra**.
- {windows}{linux} Mantieni attiva **Resta nell'area di notifica alla chiusura della finestra**.

[Apri Notifiche e avvio](app:settings-notify)

## Altri motivi per cui un'esecuzione è saltata {#other}

- **saltato (esecuzione precedente in attesa)**: l'esecuzione precedente era ancora in corso o aspettava una tua risposta. Aprila per rispondere o lasciarla finire; il lavoro riprenderà all'orario successivo.
- **avvio non riuscito**: il lavoro non è riuscito a partire (ad esempio perché non c'è nessuna AI collegata). Passa il puntatore sullo stato per leggere il motivo.
- **Salta** seguito da una data sotto **Prossima esecuzione**: hai cliccato su **Salta una volta** per quell'esecuzione.

Per recuperare subito un'esecuzione mancata, apri il lavoro, vai al passaggio **Prova** e clicca su **Salva ed esegui ora**.

## Continua con {#next}

- [Pianificare un lavoro automatico](jobs.md)
- [Quando un'attività non riesce](failed.md)
