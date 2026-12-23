# Se il computer è spento all'ora di un lavoro

Un lavoro pianificato parte solo se il computer è acceso e Tost Work è aperto, anche senza finestra. Se a quell'ora il computer era spento o in sospensione, o Tost Work era chiuso, decidi tu cosa succede dopo.

## Le due possibilità {#choice}

- **Esegui alla riaccensione**: il lavoro parte appena il computer e Tost Work sono di nuovo attivi. Se nel frattempo ha saltato più volte, parte una volta sola.
- **Aspetta la volta dopo**: quella volta non parte. In **Ultima esecuzione** c'è scritto **saltato, computer spento**. Se non sono passati più di cinque minuti, il lavoro parte lo stesso.

Quando crei un lavoro è scelta **Esegui alla riaccensione**. Per cambiarla:

1. **Apri il lavoro**

   Premilo in **Lavori pianificati**.

   [Apri Lavori pianificati](app:jobs)

2. **Vai al passo Quando**

   Scegli in **Se il computer è spento**.

3. **Premi Salva**

   Vale dalla prossima volta.

## Farlo partire in orario {#ontime}

- Scegli un'ora in cui di solito il computer è acceso.
- In **Notifiche e avvio** accendi **Apri Tost Work quando accedi al computer**.
- {mac} Lascia accesa **Resta nella barra dei menu quando chiudi la finestra**.
- {windows}{linux} Lascia accesa **Resta nell'area di notifica quando chiudi la finestra**.

[Apri Notifiche e avvio](app:settings-notify)

## Se è stato saltato per un altro motivo {#other}

- **saltato, aspettava te**: l'esecuzione precedente era ancora in corso o aspettava una tua risposta. Aprila: se ti chiede qualcosa rispondi, e se sta lavorando lasciala finire. Il lavoro riparte dalla volta dopo.
- **non partito**: non è riuscito a iniziare, per esempio perché nessuna AI è collegata. Passa il puntatore sopra per leggere il motivo.
- **Salta** e una data, sotto **Prossima esecuzione**: hai premuto **Salta una volta**, e quell'esecuzione resta fuori.

Per recuperarlo subito apri il lavoro, vai al passo **Prova** e premi **Salva ed esegui ora**.

## Continua con {#next}

- [Far partire un lavoro da solo](jobs.md)
- [Un'attività non è riuscita](failed.md)
