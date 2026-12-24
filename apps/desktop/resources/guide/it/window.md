# Come è fatta la finestra

A sinistra trovi la barra laterale con le sezioni e le attività recenti. Al centro c'è la schermata aperta, mentre in un'attività compare anche un pannello a destra con file e impostazioni.

## La barra laterale {#sidebar}

- **Cerca** (`mod K`) trova attività (per titolo o testo della richiesta), progetti e articoli della guida.
- **Nuova attività** (`mod N`) è il punto di partenza per affidare un lavoro all'AI.
- **Progetti** elenca le cartelle in cui lavora l'AI.
- **Skill** raccoglie le istruzioni riutilizzabili per i lavori che ripeti spesso.
- **Lavori pianificati** e **Bacheca** compaiono dal livello Intermedio in su (vedi [Sezioni che non vedi](window.md#levels)).
- **Attività recenti** mostra le ultime otto attività. Per trovare quelle precedenti usa **Cerca**, la pagina del progetto o la Bacheca.
- In basso, il tuo nome apre **Su di te** (le informazioni condivise con l'AI) e l'ingranaggio apre le **Impostazioni** (`mod ,`).

Premi `mod B` quando non stai scrivendo per comprimere la barra laterale in una striscia di icone.

## Le icone accanto alle attività {#icons}

- Mano: **tocca a te**, perché l'AI attende una risposta o una conferma.
- Cerchio che ruota: **in corso**.
- Pallino ambra: **da vedere**, cioè completata ma non ancora controllata.
- Spunta: **finita** e controllata.
- Cerchio tratteggiato: **bozza**, salvata per dopo e non ancora avviata.
- Quadrato grigio: **fermata**.
- Avviso rosso: **errore**.

## Dentro un'attività aperta {#task}

Al centro vedi la conversazione, le anteprime dei file e la casella in fondo per scrivere nuovi messaggi. Quando l'AI finisce un passaggio, le operazioni intermedie si comprimono in una sola riga con la durata: cliccala per riaprirle.

Dall'alto verso il basso, il pannello a destra contiene:

- i file creati o modificati, con i comandi per [ripristinare le versioni precedenti](restore.md),
- i file **Usati** dall'AI come punto di partenza,
- le skill usate durante l'attività,
- le **Impostazioni dell'attività** per i lavori nei progetti (modello, skill e cartella di salvataggio; una [modifica veloce](switch.md#cant) non ha questa sezione),
- **Segnala questo risultato** per segnalare [risposte inappropriate o pericolose](report.md#result).

## Quando la conversazione viene riassunta {#summary}

L'AI può tenere in memoria solo una conversazione di lunghezza limitata. Quando un'attività lunga supera quel limite, l'AI riassume i messaggi precedenti e prosegue da lì. La riga **Conversazione riassunta per continuare** segnala il punto in cui è successo: cliccala per vedere cosa è rimasto intatto e cosa è stato sintetizzato. I tuoi file non vengono modificati.

Ogni riassunto perde qualche dettaglio. Se l'AI tralascia un'indicazione data prima, ripetila nel messaggio successivo. Dopo il terzo riassunto, Tost Work propone una sola volta **Continua in una nuova attività**.

{expert} Nelle **Impostazioni dell'attività**, la riga **Conversazione** mostra quanto spazio è occupato e quante volte è stata riassunta. Quando l'AI è ferma, clicca su **Riassumi** per accorciarla subito.

## Sezioni che non vedi {#levels}

Il livello scelto decide quali sezioni compaiono nella barra laterale. **Principiante** include progetti, skill e modifiche veloci; da **Intermedio** in su si aggiungono **Lavori pianificati** e **Bacheca**. In **Livello e sezioni** puoi cambiare livello oppure attivare o disattivare singole sezioni mantenendo il livello attuale. Quando cambi livello, la visibilità delle sezioni torna ai valori predefiniti del nuovo livello.

[Apri Livello e sezioni](app:settings-level)

## Quando chiudi la finestra {#close}

{mac} Tost Work resta aperto in background, così le attività in corso terminano e i lavori pianificati partono in orario.

{windows}{linux} Tost Work resta aperto finché in **Notifiche e avvio** è attiva l'opzione **Resta nell'area di notifica alla chiusura della finestra**, permettendo alle attività di terminare e ai lavori pianificati di partire in orario. Se la disattivi, chiudere la finestra chiude l'app.

{mac} Clicca sull'icona di Tost Work nella barra dei menu in alto per vedere le attività in attesa di te, quelle in corso e i prossimi lavori pianificati.

{windows} Clicca sull'icona di Tost Work nell'area di notifica accanto all'orologio per vedere le attività in attesa di te, quelle in corso e i prossimi lavori pianificati.

{linux} Clicca sull'icona di Tost Work nell'area di notifica per aprire il menu con le attività che aspettano te e il prossimo lavoro pianificato.

Per chiudere completamente l'app, fai clic destro sull'icona e scegli **Esci da Tost Work**. Se c'è un'attività in corso, Tost Work ti avvisa prima; alla riapertura puoi proseguire cliccando su **Riprendi**.

## Tastiera e menu {#keys}

Premi `mod /` per aprire l'elenco **Scorciatoie da tastiera** (disponibile anche in Impostazioni e nel menu **Aiuto**). Sulle tastiere in cui `/` si trova sul tasto 7, come quella italiana, premi anche Maiusc.

{windows}{linux} La barra dei menu è nascosta di default: premi Alt per mostrarla.

## Continua con {#next}

- [La tua prima attività](first.md)
- [Creare un progetto da una cartella](project.md)
- [Seguire tutte le attività nella Bacheca](board.md)
