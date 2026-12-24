# Cosa può toccare l'AI sul computer

In un progetto l'AI lavora nella cartella del progetto, e senza progetto in una cartella temporanea. Tost Work controlla quello che fa mentre lavora, ma non può impedire tutto. Qui trovi cosa è bloccato e cosa no.

## Cosa fa senza chiedere {#free}

- Legge i file della cartella, gli allegati e le skill.
- Crea file nuovi, e cambia quelli che ha appena creato nella stessa attività.
- Lancia comandi, per esempio per scrivere un documento Word o fare un calcolo.
- Cerca sul web e apre pagine.

## Cosa ti chiede prima {#asks}

Prima di sostituire un file che c'era già, o di eliminarne uno, si ferma e aspetta te, come spiega [Quando l'AI chiede di sostituire o eliminare un file](approve.md). Un programma lanciato dall'AI può però farlo senza chiedere, come è scritto più sotto. I file che lasci eliminare vanno nel Cestino.

## Cosa è bloccato {#blocked}

- **Scrivere fuori dalla cartella.** I comandi girano in una sandbox, uno spazio protetto che li lascia scrivere solo nella cartella dell'attività e nelle cartelle temporanee del computer. Fa eccezione Claude su Windows.
- **Eliminare file con un comando.** Tost Work rifiuta i comandi che riconosce, e l'AI deve passare dalla scheda.

## Cosa non è bloccato {#open}

- **Leggere altrove.** L'AI ha l'istruzione di leggere solo la cartella, gli allegati e le skill. È un'istruzione, non un blocco, perché la sandbox è lì per impedire di scrivere fuori. Un comando potrebbe quindi leggere un altro file del computer.
- **Cambiare un file con un programma.** Un programma o uno script lanciato dall'AI può cambiare o eliminare un file della cartella senza che compaia la scheda, e in quel caso il file eliminato non passa dal Cestino. Spesso lo recuperi [rimettendo com'era la cartella](restore.md#folder).
- **Farsi ingannare.** Un documento o una pagina web può contenere istruzioni scritte apposta per l'AI. Fai attenzione ai file che arrivano da persone che non conosci.

> **Consiglio:** tieni un backup delle cartelle importanti, e dai a ogni progetto una cartella con dentro solo quello che serve.

## Cosa cambia da un sistema all'altro {#systems}

Per ChatGPT il limite di scrittura vale su Mac, Windows e Linux. Per Claude vale su Mac e Linux, ma non su Windows.

{windows} Anthropic non ha ancora attivato la protezione che impedisce ai comandi di Claude di scrivere fuori dalla cartella. Quando modifica i file direttamente, Claude lavora solo lì e chiede prima di cambiarne o eliminarne uno. Gli altri comandi che lancia potrebbero cambiare un file senza chiedere, anche altrove nel PC. Per i documenti delicati usa ChatGPT.

{linux} La sandbox ha bisogno di bubblewrap, e per Claude anche di socat. Il pacchetto per Debian e Ubuntu li installa da solo. Con l'AppImage, se manca qualcosa le attività non partono e Tost Work mostra i comandi da eseguire.

{mac} La sandbox fa parte del sistema, quindi non devi installare niente.

## Continua con {#next}

- [Quando l'AI chiede di sostituire o eliminare un file](approve.md)
- [Rimettere un file com'era](restore.md)
- [Cosa viene inviato all'AI](sent.md)
