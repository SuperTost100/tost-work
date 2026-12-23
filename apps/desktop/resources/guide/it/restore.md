# Rimettere un file com'era

Prima che l'AI sostituisca un tuo file, Tost Work ne tiene una copia, e in un progetto copia tutta la cartella prima di ogni tuo messaggio. Se il risultato non ti convince puoi quindi tornare indietro, per un solo file o per tutti.

## Un solo file {#one}

Vale per i file che c'erano già quando l'AI li ha sostituiti, compresi quelli che la stessa attività aveva creato in una risposta precedente. Un file appena creato non ha una versione precedente: per quello c'è il ripristino della cartella, più sotto.

1. **Apri l'attività che ha cambiato il file**

   La trovi tra le **Attività recenti**, oppure con **Cerca** (`mod K`).

2. **Trova il file nel pannello a destra**

   Sotto il nome di un file sostituito c'è scritto **Versione precedente**.

   ![Un file sostituito, tra i file dell'attività.](figure:filerow)

3. **Premi Ripristina**

   Il file torna com'era prima che l'AI lo sostituisse, e la riga dice **Ripristinata**. Con **Annulla**, nella stessa riga, rimetti la versione dell'AI.

Il pulsante è spento mentre l'attività lavora o aspetta una tua risposta.

## Tutta la cartella {#folder}

Riporta indietro tutto quello che l'AI ha fatto ai file dopo il tuo ultimo messaggio, compresi i file che ha creato.

1. **Premi Ripristina… nella riga Tutta la cartella**

   È in fondo ai file dell'attività, e dice **Com'era prima del tuo ultimo messaggio**.

   ![La riga della cartella, sotto i file dell'attività.](figure:folderrow)

2. **Leggi cosa cambierà**

   La scheda elenca i file in tre gruppi: quelli che tornano com'erano, quelli che vanno nel Cestino perché li aveva creati l'AI, e quelli che restano come sono, per esempio perché li hai modificati tu dopo l'AI. Finché non confermi non cambia niente.

3. **Premi Ripristina la cartella**

   La conversazione resta. Se cambi idea, **Annulla** nella stessa riga rimette i file dell'AI, finché non invii un altro messaggio.

Tutti e due tornano indietro di un solo passo: il file a prima dell'ultima sostituzione, la cartella a prima del tuo ultimo messaggio.

> **Consiglio:** quando l'AI chiede di sostituire un tuo file, con **Salva come nuovo file** li tieni tutti e due. Queste copie non coprono tutti i casi, elencati qui sotto, quindi tieni un backup dei file che non puoi perdere.

## Quando non si può {#cant}

- **La cartella pesa più di 2 GB o ha troppi file.** Tost Work non riesce a copiarla prima di ogni messaggio, quindi la riga dice che non si può ripristinare. I singoli file sostituiti si ripristinano lo stesso.
- **Sul disco c'è poco spazio.** Anche in questo caso la cartella non viene copiata, e la riga lo dice.
- **Un'altra attività sta lavorando nella stessa cartella.** Potrai ripristinarla quando si ferma.
- **Sotto il file c'è scritto Nessuna versione precedente.** L'ha cambiato un programma usato dall'AI, e Tost Work non è riuscito a tenerne una copia.
- {mac}{windows} **Il file è solo nel cloud.** OneDrive e iCloud possono lasciare un file online senza il suo contenuto sul computer. Tost Work non lo copia, perché dovrebbe scaricarlo, e **Ripristina la cartella com'era** lo lascia com'è.
- **Le versioni precedenti sono state eliminate.** Tost Work le tiene per 90 giorni e fino a 5 GB di spazio, e non elimina mai quelle di un'attività che lavora, che aspetta te o che è ancora da vedere. I due limiti si cambiano in Impostazioni, sotto **Attività e file**.

[Apri Attività e file](app:settings-tasks)

## Altri casi {#other}

- Un file che hai lasciato eliminare all'AI è nel Cestino del computer, da dove lo recuperi come ogni altro file.
- In una [modifica veloce](quick.md) l'originale non viene toccato: l'AI lavora su una copia finché non premi **Salva una copia**.
- Anche le skill tengono le versioni: in **Skill**, nella colonna a destra, sotto **Versioni** ognuna ha il suo **Ripristina**, tranne quella in uso.

## Continua con {#next}

- [Quando l'AI chiede di sostituire o eliminare un file](approve.md)
- [Controllare il lavoro dell'AI](review.md)
- [Cambiare un solo file con una modifica veloce](quick.md)
