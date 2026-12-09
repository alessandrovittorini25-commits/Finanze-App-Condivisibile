# Finanze

App personale per spese, entrate e investimenti. Gira in locale sul Mac e si usa anche dal
telefono sulla Wi-Fi di casa. Scarica da sola i movimenti della banca, li categorizza imparando
dalle correzioni e calcola patrimonio, budget e riepilogo fiscale delle cripto.

È nata per un uso vero: la uso ogni giorno sui miei conti, ed è stata costruita e rifinita
partendo dai problemi che saltavano fuori con i dati reali. Questo repository contiene **solo il
codice**: nessun dato, nessuna chiave. I nomi e le descrizioni che compaiono nei test sono inventati.

> Progetto sviluppato con l'intelligenza artificiale: vedi
> [Come è stata costruita](#come-è-stata-costruita).

---

## Cosa fa

| Area | Funzioni |
| --- | --- |
| **Movimenti** | Entrate, uscite e giroconti con conto, categoria, ricerca e filtri per mese. Import di estratti conto CSV con controllo dei doppioni. |
| **Banche (PSD2)** | Collegamento in sola lettura tramite [Enable Banking](https://enablebanking.com). I movimenti arrivano da soli, restano in attesa e diventano movimenti veri solo quando li confermi. |
| **Categorie che imparano** | Ogni correzione diventa una regola: la volta dopo lo stesso negozio va nella categoria giusta. I movimenti abbastanza sicuri si confermano da soli, gli altri aspettano te. |
| **Riconoscimenti automatici** | Giroconti fra i propri conti (per IBAN o parola chiave), resi collegati all'acquisto originale e contati nel mese dell'acquisto, pagamenti divisi, importi rivisti dalla banca dopo la conferma. |
| **Quadratura** | Confronta il saldo calcolato con quello vero della banca e spiega la differenza (movimenti in attesa, pagamenti non ancora pubblicati). |
| **Investimenti** | Cripto, azioni, ETF e obbligazioni, con acquisti, vendite, prezzo medio e valore aggiornato. Import automatico da Kraken con le commissioni e le ricompense. Wallet Bitcoin controllati con il solo indirizzo pubblico. |
| **Fisco cripto** | Plusvalenze e minusvalenze dell'anno con esportazione CSV per il commercialista. |
| **Budget e analisi** | Tetti per categoria, movimenti ricorrenti, andamento del patrimonio, categorie abbinate lette al netto (es. prestiti e restituzioni). |
| **Bot Telegram** | Annoti una spesa scrivendo «caffè 1,20» e ricevi avvisi: budget sforati, conti che non quadrano, permesso della banca in scadenza. Gli avvisi partono solo quando la situazione cambia, così non diventano rumore. |

## Architettura

- **Next.js 16** (App Router, Server Components, Server Actions) con **React 19** e **TypeScript**
  in modalità `strict`.
- **SQLite** tramite il modulo nativo `node:sqlite` di Node 24: nessun ORM e nessun database
  esterno. Lo schema si aggiorna da solo all'avvio con migrazioni idempotenti.
- **Tailwind CSS 4** per l'interfaccia, **Recharts** per i grafici. Installabile come app dal
  telefono (Web App Manifest).
- **Motore di sottofondo** (`lib/motore.ts`), avviato da `instrumentation.ts` nello stesso
  processo del server: ogni 5 minuti scarica banca e Kraken, legge i messaggi del bot, applica i
  ricorrenti e manda gli avvisi.
- **Servizio macOS** (`scripts/servizio.sh`): l'app parte al login tramite `launchd` e si apre
  da un'icona nel Dock.

La logica è separata dalle pagine: le regole (riconoscimento giroconti, abbinamento dei resi,
calcolo fiscale, lettura delle frasi del bot…) sono funzioni pure in `lib/` che non toccano il
database, così si provano da sole nei test.

```
app/          pagine e API (Next.js App Router)
components/   componenti dell'interfaccia
lib/          logica, database, integrazioni (banca, Kraken, Telegram, prezzi)
test/         test automatici (node:test)
scripts/      servizio macOS, installazione, controlli di privacy e primo avvio
```

## Sicurezza e privacy

È un'app che contiene dati finanziari, quindi la sicurezza è stata trattata come una funzione.

- **Local-first**: i dati stanno solo nella cartella `data/` del Mac (permessi `700`), esclusa
  da git. Non c'è nessun server esterno.
- **Solo su questo Mac** per impostazione predefinita: l'app ascolta su `127.0.0.1` e si apre
  alla Wi-Fi di casa solo se lo scegli da Impostazioni.
- **PIN** salvato come impronta con sale, confronto a tempo costante, attese crescenti dopo i
  tentativi sbagliati (fino a 15 minuti). Il controllo sta nel `proxy.ts` di Next, davanti a
  **ogni** richiesta: pagine, API e Server Actions.
- **Banca in sola lettura** (PSD2): l'app può leggere i movimenti, non spostare soldi. Le chiavi
  di Kraken, banca e Telegram sono file con permessi `600`.
- **Backup** senza i dati del PIN, e un ripristino non può cambiarlo.
- **CSV sicuri**: le descrizioni che Excel scambierebbe per formule restano testo.
- **Controllo privacy automatico** (`npm run privacy`): blocca la pubblicazione se trova database,
  chiavi, token, IBAN, email, indirizzi di wallet o percorsi personali.

## Qualità

```bash
npm test             # 238 test automatici
npm run lint         # ESLint
npx tsc --noEmit     # controllo dei tipi
npm run privacy      # nessun dato personale nel codice
npm run smoke:vuoto  # il primo avvio parte con un archivio vuoto
npm run build        # build di produzione
```

I test coprono soprattutto le regole dove un errore costa soldi o fiducia: giroconti, resi,
doppioni, categorie, fisco, backup, PIN, CSV.

## Come è stata costruita

L'app è stata sviluppata con un assistente di programmazione basato sull'intelligenza artificiale
(**Claude Code** di Anthropic). Il lavoro è diviso così:

- **io** decido cosa serve partendo dall'uso quotidiano, provo ogni funzione sui miei conti veri,
  segnalo quello che non torna (un giroconto contato come spesa, un reso nel mese sbagliato, un
  movimento che sparisce) e scelgo fra le soluzioni proposte;
- **l'AI** scrive codice e test, ricostruisce la causa dei problemi a partire dai dati e fa
  revisioni di sicurezza su richiesta (l'ultima ha portato all'aggiornamento di Next.js, al PIN
  tolto dai backup e alla protezione dei CSV).

Il metodo: ogni correzione nasce da un caso reale, diventa prima un test che lo riproduce e solo
dopo una modifica al codice. Le operazioni sui dati veri si fanno prima su una copia, e prima di
ogni modifica al database si salva un backup.

Dentro l'app non c'è un modello di linguaggio: categorie, abbinamenti e lettura delle frasi del
bot sono regole deterministiche, spiegabili e provate dai test, che imparano dalle correzioni
dell'utente.

## Installazione su Mac

Serve [Node.js](https://nodejs.org) 24 o successivo.

1. **Code → Download ZIP** e decomprimi.
2. Doppio clic su **Installa Finanze.command**. Se macOS lo blocca: clic destro → **Apri**.
3. Alla fine trovi **Finanze.app** in `~/Applications`.

Al primo avvio l'archivio è vuoto: crea i tuoi conti da **Impostazioni → Conti**.

Per sviluppo:

```bash
npm ci
npm run dev   # http://localhost:4400
```

### Collegamenti facoltativi

- **Banche**: serve un'applicazione personale su Enable Banking e la sua chiave `.pem`, da mettere
  in `data/`.
- **Kraken**: una chiave API con i soli permessi di lettura.
- **Telegram**: un bot creato con BotFather.

Senza collegamenti l'app funziona lo stesso, con i movimenti inseriti a mano o importati da CSV.
Per i wallet si inserisce solo l'indirizzo pubblico: mai seed phrase o chiavi private.

### Dal telefono

Da **Impostazioni → Da dove si apre** scegli **Anche dal telefono**: l'app diventa raggiungibile
sulla Wi-Fi di casa (il Mac deve restare acceso). Su reti pubbliche torna a **Solo su questo Mac**:
il traffico locale è HTTP e il PIN non lo cifra.
