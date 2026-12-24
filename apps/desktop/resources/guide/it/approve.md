# Quando l'AI chiede di sostituire o eliminare un file

L'AI crea nuovi file senza chiedere permesso. Prima di sostituire un file già esistente o di eliminarlo, invece, si ferma e chiede conferma, tranne in [alcuni casi](approve.md#notasked). Lo stato passa a **tocca a te** e l'AI attende la tua decisione, anche per ore.

## Sostituire un file {#replace}

La richiesta indica il nome del file e offre tre opzioni:

- **Sostituisci**: salva la versione dell'AI al posto della tua. Tost Work conserva una copia di sicurezza del file precedente così puoi [ripristinarlo](restore.md).
- **Salva come nuovo file**: lascia intatto il tuo file e salva quello dell'AI con un altro nome. È la scelta più sicura se sei indeciso, perché li tieni entrambi.
- **Non salvare**: lascia invariato il tuo file e scarta la versione dell'AI.

## Eliminare un file {#delete}

- **Sposta nel Cestino**: sposta i file elencati nel Cestino del computer, da dove puoi recuperarli.
- **Mantieni**: lascia i file dov'erano e fa proseguire l'AI con il resto del lavoro.

## Dove rispondere {#where}

Puoi decidere dentro l'attività oppure dal pannello destro della [Bacheca](board.md). La richiesta compare anche nell'elenco in attesa sotto **Nuova attività**: cliccandola apri l'attività. Se le notifiche sono attive, Tost Work ti avvisa quando la finestra è in secondo piano.

## Quando l'AI non chiede conferma {#notasked}

- **Il file è stato creato dall'attività e quel lavoro non è ancora finito** (anche dopo un arresto, un errore o una domanda). Appena l'AI termina la risposta, il file conta come tuo e le modifiche successive richiedono conferma.
- **Stai provando una skill.** La [prova di una skill](trial.md) lavora sempre e solo su copie dei tuoi file.
- **Un comando o uno script eseguito dall'AI modifica il file.** Tost Work controlla i comandi prima di eseguirli, ma uno script può comunque modificare o eliminare un file senza passare dalla richiesta di conferma, e in quel caso l'eliminazione non passa dal Cestino. A fine attività i file coinvolti compaiono nel pannello a destra e di solito puoi [ripristinare l'intera cartella](restore.md#folder).

Per sicurezza, mantieni sempre un backup delle cartelle importanti. Su Windows, Claude presenta eccezioni aggiuntive spiegate in [Cosa può toccare l'AI sul computer](touch.md#systems).

Queste conferme non possono essere disattivate, nemmeno attivando **Fai meno domande** nelle Impostazioni.

## Continua con {#next}

- [Ripristinare un file o una cartella](restore.md)
- [Cosa può toccare l'AI sul computer](touch.md)
- [Controllare il lavoro dell'AI](review.md)
