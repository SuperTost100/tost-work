# Avviare una ricerca approfondita

Con la ricerca approfondita l'AI cerca sul web da più angolazioni, apre e legge le pagine che trova e prepara un report scritto con fonti numerate. Usala quando devi prendere una decisione e una risposta rapida non basta, ad esempio per confrontare fornitori o verificare quali bandi riguardano la tua azienda.

## Impostare la ricerca {#ask}

1. **Clicca sul pulsante con il globo accanto a +**

   Nella casella di testo di **Nuova attività**, di un progetto o di un'attività già aperta, clicca sul pulsante con il globo accanto a **+** (oppure digita `/` e seleziona **Ricerca approfondita…**). Il pulsante resta premuto finché la ricerca approfondita è attiva, e cliccandolo di nuovo la disattivi. Quando il piano è già aperto, il pulsante non è cliccabile e per rinunciare alla ricerca usi **Annulla** sotto il piano. Dentro un'attività, il pulsante è in grigio mentre l'AI sta lavorando e non compare se l'attività ha già una ricerca conclusa.

   [Apri Nuova attività](app:home)

2. **Descrivi cosa vuoi scoprire**

   Indica anche l'obiettivo, l'area geografica e il periodo che ti interessano, così l'AI orienta bene le ricerche. Poi clicca su **Prepara piano di ricerca**.

3. **Rispondi a eventuali domande**

   L'AI chiede solo i dettagli che non può ricavare dalla tua richiesta, poi prepara il piano.

## Controllare il piano {#plan}

La ricerca parte solo quando clicchi su **Avvia ricerca**. Prima controlla il **Piano di ricerca** e modificalo direttamente sulla scheda oppure scrivendo nella casella in basso cosa vuoi cambiare:

- **Domande di ricerca** elenca i punti che l'AI approfondirà. Puoi modificarli, eliminarli o aggiungerne fino a dieci.
- **Fonti da consultare** stabilisce se cercare sul web, nei tuoi file o in entrambi.
- **Profondità** imposta il limite massimo di fonti raccolte: fino a 10 con **Rapida**, 25 con **Normale** e 50 con **A fondo**.
- **Report** permette di scegliere tra un documento Word o un PDF.

Sotto le opzioni la scheda indica quanta parte del limite di 5 ore del tuo abbonamento (oppure del limite settimanale, quando Claude fornisce solo quello) hai già usato, compreso ciò che fai in altre app e in altre attività, quando si azzera, quante altre attività stanno usando lo stesso abbonamento adesso e una stima per questa ricerca basata sulle tue ricerche precedenti a quella profondità o sulle nostre misure per quel tipo di abbonamento. Senza riferimenti non compare alcuna stima, e se lo spazio rimasto potrebbe non bastare la scheda ti avvisa. Il piano di ricerca rimane salvato anche se chiudi Tost Work, quindi puoi avviarlo più tardi.

## Seguire l'avanzamento {#follow}

L'AI affronta una domanda del piano alla volta, e Tost Work la rimanda a cercare ancora se per quella domanda ha fatto troppo poche ricerche o ha consultato troppo poche pagine e fonti rispetto alla profondità scelta. Sotto ogni domanda vedi quante fonti ha tenuto e quante pagine ha letto, mentre la scheda aggiorna il consumo dell'abbonamento e nel pannello a destra compaiono le fonti numerate. Una ricerca può richiedere molto tempo, ma nel frattempo puoi passare ad altre attività. Con le profondità **Normale** e **A fondo**, una volta scritto il report, Tost Work chiede all'AI di rileggerlo come farebbe chi ha posto la domanda, cercare ciò che manca e calcolare il costo complessivo quando si tratta di spese o prezzi (basandosi su valori tipici che indica chiaramente se non conosce i tuoi). Il report risulta finito solo dopo questo aggiornamento, mentre con **Rapida** questo passaggio non avviene.

Se clicchi su **Ferma**, quanto raccolto finora resta salvato. Puoi poi scegliere **Scrivi il report con quanto raccolto** oppure **Riprendi ricerca**.

## Leggere e verificare il report {#read}

Tost Work aggiunge l'elenco numerato delle fonti in fondo al report stesso, con il collegamento per ciascuna. Cliccando su un numero nell'anteprima leggi l'estratto e puoi aprire la pagina originale. Tost Work apre direttamente ogni pagina web citata per verificare ogni estratto parola per parola: una piccola spunta nell'elenco delle fonti compare solo quando tutti gli estratti presi da quella fonte sono stati trovati, mentre se anche uno solo non è verificabile (per esempio in un PDF scansionato, una tabella complessa o una pagina con accesso) la spunta non compare e aprendo la fonte vedi quale. Sotto il report controlla gli avvisi prima di fare affidamento sui risultati:

- **Incerto o in contrasto** segnala i punti in cui le fonti non concordano o esiste una sola fonte.
- **Estratto non trovato nella pagina** evidenzia le fonti il cui estratto non corrisponde parola per parola alla pagina, perché la pagina è cambiata o l'AI lo ha riformulato.
- **Apertura non verificata** segnala le fonti che a Tost Work non risultano aperte dall'AI: aprile nel browser per controllarle.
- **Numeri di citazione senza fonte corrispondente** elenca i numeri nel report che rimandano a una fonte inesistente o scartata in questa ricerca.
- **Scartate** raccoglie le pagine in cui l'AI ha segnalato istruzioni rivolte a sé. L'AI ha l'istruzione di non seguirle e di non usare quelle pagine come fonti, e cliccandone una vedi cosa conteneva.

Sotto un report finito, **Usa il report per** propone richieste pronte: **Un aggiornamento** (disponibile dopo un giorno dal report), **Un foglio Excel** e **Una presentazione**. Cliccandone una, il testo entra nella casella così puoi modificarlo prima di inviarlo, senza che nulla parta da solo.

> **Consiglio:** anche con gli estratti verificati, l'AI può fraintendere un dettaglio. Se una decisione dipende da una cifra o una scadenza, apri sempre la pagina originale per controllarla.

## Se la ricerca si ferma prima della fine {#stops}

- **Il tuo piano ha raggiunto il limite.** Tutto ciò che è stato raccolto resta salvato. Puoi lasciare che la ricerca riprenda in automatico quando il limite si azzera (se Tost Work rimane aperto), oppure proseguire subito con l'altra AI collegata.
- **Nessuna connessione a internet.** La ricerca va in pausa e riparte in automatico appena torna la connessione.
- **Nessuna fonte trovata.** In questo caso non viene creato alcun report. Clicca su **Cerca in modo più ampio** per riprovare con ricerche meno restrittive.

## Limiti {#limits}

- **Solo lettura sul web.** L'AI non compila moduli e non effettua accessi, quindi non può leggere pagine protette da login. I termini che cerca vengono inviati al motore di ricerca, e aprire una pagina invia una richiesta a quel sito.
- **I tuoi file non vengono modificati.** Durante la ricerca l'AI legge soltanto i file e salva il risultato in file nuovi.
- **Una sola ricerca per attività.** Una volta pronto il report puoi fare domande di approfondimento nella casella, ma per un nuovo argomento avvia una nuova attività.

## Continua con {#next}

- [Quando l'abbonamento raggiunge il limite](limits.md)
- [Controllare il lavoro dell'AI](review.md)
- [Cosa viene inviato all'AI](sent.md)
