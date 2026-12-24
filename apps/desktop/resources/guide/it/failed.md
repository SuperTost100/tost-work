# Quando un'attività non riesce

Quando un problema blocca un'attività, il suo stato diventa **errore** e il motivo compare in fondo alla conversazione. I file già creati restano intatti e quasi sempre puoi ripartire dallo stesso punto.

1. **Leggi il messaggio di errore**

   Il motivo compare di solito in fondo alla conversazione dopo **Errore** (alcuni casi, come una conversazione troppo lunga o la sandbox non pronta, mostrano un titolo proprio). I casi più frequenti sono elencati qui sotto.

2. **Sistema ciò che manca**

   Se accanto al messaggio trovi **Apri Impostazioni** o **Apri Account AI**, cliccaci sopra per andare subito alla schermata giusta.

3. **Invia un messaggio per riprovare**

   Scrivi per esempio "riprova" nella casella in fondo e invia. L'AI conserva la conversazione, quindi non devi ricominciare da capo.

## Le cause più comuni {#reasons}

- **Tost Work non riesce a raggiungere l'AI.** Controlla la connessione a internet.
- **L'accesso è scaduto o non hai ancora effettuato l'accesso.** Clicca su **Apri Impostazioni**, poi su **Accedi** nella riga di quell'AI.
- **L'abbonamento ha raggiunto il limite di utilizzo.** Vedi [Quando l'abbonamento raggiunge il limite](limits.md).
- **La cartella del progetto manca o non risponde.** Vedi [Quando manca la cartella di un progetto](folder.md).
- **Il programma dell'AI non è aggiornato.** Clicca su **Apri Account AI**, poi su **Aggiorna**.
- **La conversazione è diventata troppo lunga.** Vedi [qui sotto](failed.md#long) come continuare.
- **Manca la chiave del corso.** Incollala di nuovo in **Account AI**.
- {linux} **La sandbox non è pronta.** Esegui in un terminale i comandi mostrati nell'attività, poi clicca su **Controlla e riprova**.

[Apri Account AI](app:settings-accounts)

## Se la conversazione è troppo lunga {#long}

Tost Work gestisce anche le attività lunghe facendo [riassumere la conversazione](window.md#summary) all'AI quando serve. Si ferma solo se nemmeno il riassunto entra nello spazio disponibile, cosa che succede soprattutto con un singolo file molto grande. Il lavoro svolto finora resta salvo e hai due scelte:

- **Continua in una nuova attività** apre una nuova attività con la tua richiesta già nella casella. L'AI riceve i messaggi precedenti e l'elenco dei file creati finora, mentre la vecchia attività resta intatta. Se la conversazione era molto lunga riceve la prima richiesta e i messaggi più recenti, e i messaggi molto lunghi perdono la parte centrale: aggiungi alla richiesta eventuali dettagli importanti rimasti fuori. Poi clicca su **Avvia**.
- **Riprova qui** riassume nuovamente la conversazione e continua nella stessa attività.

Se il problema dipende da un file molto grande, dividilo in parti più piccole oppure chiedi all'AI di leggerlo una sezione alla volta.

## Se l'attività è fermata {#stopped}

Un'attività con stato **fermata** non ha subito un errore. Se l'hai fermata tu, invia un messaggio per farla ripartire. Se si è fermata perché hai chiuso Tost Work, clicca su **Riprendi**.

## Se è finita ma il risultato non va bene {#wrong}

Non si tratta di un errore dell'app. Indica all'AI cosa correggere nella casella di testo, oppure [ripristina i file](restore.md) e formula la richiesta in modo diverso. Una richiesta più precisa o l'opzione **Approfondito** spesso migliorano il risultato.

## Se il problema continua {#still}

Chiudi completamente l'app con **Esci da Tost Work**, riaprila e riprova. Se compare sempre lo stesso errore, [segnalalo](report.md).

## Continua con {#next}

- [Quando l'abbonamento raggiunge il limite](limits.md)
- [Quando manca la cartella di un progetto](folder.md)
- [Segnalare un problema](report.md)
