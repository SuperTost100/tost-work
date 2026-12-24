# Impostare le istruzioni di un progetto

Le istruzioni di progetto indicano all'AI cosa vale sempre per quel progetto: chi è il cliente, quale lingua e tono usare e quali regole rispettare. L'AI le legge all'inizio di ogni attività, così non devi ripeterle ogni volta.

1. **Apri il progetto**

   Selezionalo in **Progetti**.

   [Apri Progetti](app:projects)

2. **Clicca su Modifica nella riga Istruzioni**

   È la prima riga della colonna a destra.

3. **Scrivi le regole**

   Usa frasi brevi, una per riga. Per esempio: "Il cliente è Alpi Logistica. Scrivi in italiano dando del Lei. Indica sempre i prezzi IVA esclusa. Cita il documento da cui prendi ogni dato."

4. **Clicca su Salva**

   Le istruzioni valgono per tutte le nuove attività del progetto. In un'attività già iniziata, l'AI riceve le modifiche con il tuo messaggio successivo.

## Cosa inserire e cosa evitare {#what}

Inserisci le regole valide per tutto il progetto: dati del cliente, lingua, tono, criteri per i nomi dei file e controlli fissi. Ciò che serve per un solo lavoro va nella richiesta dell'attività. Non inserire password o codici di accesso, perché le istruzioni vengono [inviate all'AI](sent.md) a ogni attività.

## Istruzioni, skill o Su di te {#which}

- Le istruzioni di progetto valgono per tutte le attività di un singolo progetto.
- Una [skill](skill.md) spiega come svolgere un tipo di lavoro ricorrente (ad esempio un preventivo) in tutti i progetti.
- **Su di te** raccoglie le informazioni sempre valide su di te e sul tuo lavoro: si apre cliccando sul tuo nome in fondo alla barra laterale.

{advanced} Se la cartella del progetto contiene un file CLAUDE.md o AGENTS.md, l'AI legge anche quello (fino a 32 KB per file).

## Limiti {#limits}

Le istruzioni non eliminano le richieste di conferma prima di [sostituire o eliminare un file](approve.md) e non ampliano ciò che l'AI può toccare (su Windows però i comandi di Claude non sono limitati alla cartella del progetto: vedi [cosa cambia da un sistema all'altro](touch.md#systems)). L'AI può comunque dimenticare una regola: se succede, segnalalo nel messaggio successivo.

## Continua con {#next}

- [Creare una skill](skill.md)
- [Veloce, Equilibrato o Approfondito](models.md)
- [Creare un progetto da una cartella](project.md)
