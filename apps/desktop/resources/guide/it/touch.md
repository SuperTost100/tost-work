# Cosa può toccare l'AI sul computer

In un progetto l'AI lavora nella cartella del progetto; senza progetto lavora in una cartella temporanea. Tost Work controlla cosa fa l'AI mentre esegue un'attività, ma non può impedire ogni azione. Qui trovi cosa è bloccato e cosa non lo è.

## Cosa fa senza chiedere {#free}

- Legge i file nella cartella, gli allegati e le skill attive.
- Crea nuovi file e modifica quelli che ha creato mentre quel lavoro è ancora in corso (appena termina la risposta, quei file contano come tuoi e le modifiche successive chiedono conferma, anche nella stessa attività).
- Esegue comandi, per esempio per preparare un documento Word o fare dei calcoli.
- Cerca sul web e apre pagine internet.

## Cosa ti chiede prima {#asks}

Prima di sostituire un file già esistente o di eliminarne uno, l'AI si ferma e aspetta la tua conferma, come spiegato in [Quando l'AI chiede di sostituire o eliminare un file](approve.md). Un programma o uno script lanciato dall'AI può comunque aggirare questa conferma, come indicato più sotto. I file che consenti di eliminare finiscono nel Cestino.

## Cosa è bloccato {#blocked}

- **Scrivere fuori dalla cartella.** I comandi girano dentro una sandbox, uno spazio protetto che consente di scrivere solo nella cartella dell'attività e nelle cartelle temporanee del sistema. Claude su Windows è l'unica eccezione.
- **Eliminare file con un comando.** Tost Work blocca i comandi di eliminazione che riconosce, obbligando l'AI a passare dalla scheda di conferma.

## Cosa non è bloccato {#open}

- **Leggere file altrove.** L'AI ha l'istruzione di leggere solo la cartella, gli allegati e le skill. Si tratta di un'istruzione e non di un blocco tecnico, perché la sandbox impedisce di scrivere all'esterno ma un comando potrebbe comunque leggere un altro file sul computer.
- **Modificare un file tramite un programma.** Un programma o uno script avviato dall'AI può modificare o eliminare un file nella cartella senza mostrare la scheda di conferma, e in quel caso il file eliminato non passa dal Cestino. Spesso puoi recuperarlo [ripristinando l'intera cartella](restore.md#folder).
- **Farsi ingannare da contenuti esterni.** Un documento o una pagina web può contenere istruzioni nascoste pensate apposta per ingannare l'AI. Fai attenzione ai file provenienti da persone che non conosci.

> **Consiglio:** Tieni un backup delle cartelle importanti e assegna a ogni progetto una cartella che contenga solo i file necessari.

## Cosa cambia da un sistema all'altro {#systems}

Per ChatGPT il limite di scrittura funziona su Mac, Windows e Linux. Per Claude funziona su Mac e Linux, ma non su Windows.

{windows} Anthropic non ha ancora attivato la sandbox che impedisce ai comandi di Claude di scrivere fuori dalla cartella. Quando modifica i file direttamente, Claude lavora solo nella cartella e chiede prima di sostituirne o eliminarne uno, ma gli altri comandi che lancia potrebbero modificare file ovunque nel PC senza chiedere. Per i documenti riservati usa ChatGPT.

{linux} La sandbox richiede bubblewrap, e per Claude serve anche socat. Il pacchetto per Debian e Ubuntu li installa automaticamente. Con l'AppImage, se manca qualcosa le attività non partono e Tost Work mostra i comandi da eseguire nel terminale.

{mac} La sandbox è già inclusa in macOS, quindi non devi installare nulla.

## Continua con {#next}

- [Quando l'AI chiede di sostituire o eliminare un file](approve.md)
- [Ripristinare un file o una cartella](restore.md)
- [Cosa viene inviato all'AI](sent.md)
