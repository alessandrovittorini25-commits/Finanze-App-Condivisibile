# Finanze

App locale per tenere sotto controllo spese, entrate e investimenti. I dati restano sul tuo Mac
dentro la cartella `data/`, che GitHub ignora sempre.

## Installazione su Mac

1. Accetta l'invito al repository privato su GitHub.
2. Premi **Code → Download ZIP** e decomprimi il file.
3. Apri la cartella e fai doppio clic su **Installa Finanze.command**.
4. Se macOS lo blocca al primo tentativo, fai clic destro sul file, scegli **Apri** e conferma.
5. Al termine trovi **Finanze.app** dentro `~/Applications`.

Serve Node.js LTS. Se non è installato, la procedura apre la pagina ufficiale e ti dice come
continuare. Al primo avvio l'archivio è vuoto: crea i tuoi conti da **Impostazioni**.

## Privacy

Database, backup, PIN, collegamenti bancari, Telegram e wallet restano esclusivamente dentro la
cartella locale `data/`. Non caricare mai quella cartella su servizi di condivisione e non inviare
a nessuno chiavi `.pem`, token o parole di recupero di un wallet.

## Sviluppo manuale

```bash
npm ci
npm run dev
```

Poi apri <http://localhost:4400>.

## Primo avvio

Apri **Impostazioni → Conti** e crea un conto per ogni posto in cui tieni denaro. Scrivi il saldo
di partenza una volta sola: da quel momento entrate, spese e giroconti aggiornano automaticamente
la liquidità.

## Funzioni principali

- **Movimenti:** entrate e uscite con conto, categoria, data, ricerca e filtri mensili.
- **Importazione:** caricamento di estratti conto CSV con controllo dei duplicati.
- **Banche:** collegamento facoltativo e in sola lettura tramite Enable Banking.
- **Investimenti:** crypto, azioni ed ETF con acquisti, vendite e valore aggiornato.
- **Acquisti dal conto:** un investimento può ridurre il conto scelto senza essere contato come
  spesa mensile.
- **Budget e ricorrenti:** tetti per categoria e movimenti periodici.
- **Telegram:** bot facoltativo per annotare spese e ricevere avvisi.
- **Wallet Bitcoin:** controllo facoltativo tramite il solo indirizzo pubblico.
- **PIN e schermo privato:** protezione dell'interfaccia quando l'app è raggiungibile in rete.

## Usarla dal telefono

Al primo avvio l'app ascolta soltanto su questo Mac. Da **Impostazioni → Da dove si apre** puoi
abilitare esplicitamente **Anche dal telefono** per renderla raggiungibile sulla rete Wi-Fi di
casa; la scelta ha effetto al riavvio. Il Mac deve restare acceso e il telefono deve essere sulla
stessa rete. Su reti pubbliche torna sempre a **Solo su questo Mac**: l'app locale usa HTTP e il PIN
non cifra il traffico.

Quando registri un acquisto già comparso nei movimenti Fineco, l'app collega automaticamente
l'unico addebito compatibile per conto, importo e data. Se ci sono più addebiti plausibili non ne
sceglie uno a caso: il nuovo movimento resta separato e gli eventuali elementi in attesa possono
essere controllati o scartati dalla sezione Movimenti.

## Collegamenti facoltativi

Le banche richiedono un account personale Enable Banking e una chiave `.pem`; Telegram richiede
un bot creato con BotFather. Questi valori vengono salvati solo in `data/` e non sono necessari per
usare conti, movimenti e investimenti manualmente.

Per i wallet inserisci esclusivamente un indirizzo pubblico. Non inserire mai seed phrase, parole
di recupero o chiavi private: chi le possiede può spendere i fondi.

## Backup

Da **Impostazioni → Backup** puoi esportare il tuo archivio. Il backup contiene dati finanziari
personali: conservalo in un luogo privato e non aggiungerlo al repository.

## Aggiornamenti e problemi

Una nuova installazione conserva la precedente come `Finanze.backup-<data>.app` dentro
`~/Applications`. Il database resta nella cartella del progetto scaricato; non cancellarla se vuoi
mantenere i dati.

Per verificare il progetto da Terminale:

```bash
npm test
npm run lint
npm run privacy
npm run build
```
