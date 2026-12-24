# Ripristinare un file o una cartella

Prima che l'AI sostituisca un file esistente, Tost Work ne conserva una copia di sicurezza. Nei progetti salva inoltre una copia dell'intera cartella prima di ogni tuo messaggio. Se una modifica non ti convince, puoi tornare indietro su un singolo file oppure sull'intera cartella.

## Un solo file {#one}

Vale per i file che esistevano già prima che l'AI li sostituisse, compresi quelli creati in un passaggio precedente della stessa attività. Un file appena creato non ha una versione precedente: in un progetto puoi annullarlo con il ripristino dell'intera cartella qui sotto (in Modifica veloce non c'è e non serve, perché i nuovi file restano in una cartella temporanea finché non ne salvi una copia).

1. **Apri l'attività che ha modificato il file**

   La trovi in **Attività recenti** oppure tramite **Cerca** (`mod K`).

2. **Individua il file nel pannello a destra**

   Sotto il nome di un file sostituito compare **Versione precedente**.

   ![Un file sostituito nell'elenco dei file dell'attività.](figure:filerow)

3. **Clicca su Ripristina**

   Il file torna com'era prima della sostituzione e la riga mostra **Ripristinata**. Clicca su **Annulla** nella stessa riga per rimettere la versione dell'AI.

Il comando non è disponibile mentre l'attività è in corso o attende una tua risposta.

## Intera cartella {#folder}

Annulla tutte le modifiche ai file fatte dall'AI dopo il tuo ultimo messaggio, spostando nel Cestino i file creati in quel turno.

1. **Clicca su Ripristina… nella riga Intera cartella**

   Si trova in fondo all'elenco dei file dell'attività con la dicitura **Stato prima del tuo ultimo messaggio**.

   ![La riga Intera cartella sotto i file dell'attività.](figure:folderrow)

2. **Controlla cosa cambierà**

   Un riepilogo divide i file in tre elenchi: quelli che verranno ripristinati, i file creati dall'AI che verranno spostati nel Cestino e i file che resteranno invariati (ad esempio perché li hai modificati tu dopo l'AI). Nulla cambia finché non confermi.

3. **Clicca su Ripristina cartella**

   La conversazione resta intatta. Se cambi idea, clicca su **Annulla** nella stessa riga per ripristinare i file dell'AI (disponibile finché non invii un nuovo messaggio).

Entrambi i comandi tornano indietro di un solo passaggio: il singolo file a prima dell'ultima sostituzione, la cartella a prima del tuo ultimo messaggio.

> **Consiglio:** quando l'AI chiede di sostituire un file, scegliere **Salva come nuovo file** conserva entrambe le versioni. Le copie di Tost Work non coprono tutti i casi limite elencati qui sotto, quindi mantieni sempre un backup dei file che non puoi permetterti di perdere.

## Quando il ripristino non è disponibile {#cant}

- **La cartella supera i 2 GB o contiene troppi file.** Tost Work non può copiarla prima di ogni messaggio e lo indica nella riga. I singoli file sostituiti restano comunque ripristinabili.
- **Spazio su disco insufficiente.** Anche in questo caso la copia dell'intera cartella viene saltata e la riga ti avvisa.
- **Un'altra attività è in corso nella stessa cartella.** Attendi che si fermi prima di ripristinare.
- **Sotto il file compare Nessuna versione precedente.** Un programma o script lanciato dall'AI ha modificato il file direttamente, impedendo a Tost Work di salvarne prima una copia.
- {mac}{windows} **Il file è solo nel cloud.** OneDrive e iCloud possono tenere i file online senza scaricarli sul computer. Tost Work non li copia per evitare download automatici, e **Ripristina cartella** li lascia invariati.
- **Le versioni precedenti sono state rimosse.** Di default Tost Work conserva le copie per 90 giorni e fino a 5 GB, senza mai rimuovere quelle delle attività in corso, in attesa di risposta o ancora da vedere. Puoi cambiare entrambi i limiti in **Attività e file** nelle Impostazioni.

[Apri Attività e file](app:settings-tasks)

## Altri casi di recupero {#other}

- I file di cui hai autorizzato l'eliminazione si trovano nel Cestino del computer e si recuperano come qualsiasi altro file.
- In una [modifica veloce](quick.md) il tuo file originale non viene toccato, perché l'AI lavora su una copia temporanea finché non clicchi su **Salva una copia**.
- Anche le skill mantengono la cronologia: in **Skill**, nella colonna a destra sotto **Versioni**, clicca su **Ripristina** su qualsiasi versione precedente.

## Continua con {#next}

- [Quando l'AI chiede di sostituire o eliminare un file](approve.md)
- [Controllare il lavoro dell'AI](review.md)
- [Modificare un singolo file con Modifica veloce](quick.md)
