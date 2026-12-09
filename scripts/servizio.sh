#!/bin/bash
# Accende e spegne l'app Finanze. Lo usa l'applicazione nel Dock, ma puoi
# lanciarlo anche a mano:
#   ./scripts/servizio.sh start       → avvia e apre il browser
#   ./scripts/servizio.sh silenzioso  → avvia senza aprire niente (avvio automatico)
#   ./scripts/servizio.sh stop        → ferma il server
#   ./scripts/servizio.sh stato       → dice se è acceso
set -u

PROGETTO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORTA="${PORT:-4400}"
DATI="${FINANZE_DATA_DIR:-$PROGETTO/data}"
PIDFILE="$DATI/server.pid"
LOG="$DATI/avvio.log"

# Node non è nelle cartelle di sistema: lo cerchiamo dove è installato, senza
# fissare il numero di versione (così un aggiornamento non rompe tutto).
for d in "$HOME"/.local/nodejs/*/bin; do
  if [ -x "$d/node" ]; then
    PATH="$d:$PATH"
    break
  fi
done
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

cd "$PROGETTO" || exit 1
mkdir -p "$DATI"

# Su quali reti farsi trovare. Con "127.0.0.1" l'app esiste solo per questo
# Mac: nessuno sul Wi-Fi può nemmeno vederla, e il traffico non tocca la
# scheda di rete. Con "0.0.0.0" è raggiungibile anche dal telefono di casa.
# Lo cambia l'app da Impostazioni, oppure `npm run solo-questo-mac`.
INDIRIZZO="127.0.0.1"
if [ -f "$DATI/rete" ]; then
  letto="$(tr -d ' \t\r\n' <"$DATI/rete")"
  [ "$letto" = "0.0.0.0" ] && INDIRIZZO="0.0.0.0"
fi

acceso() { curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORTA/"; }
data_ora() { date "+%d/%m/%Y %H:%M:%S"; }

# L'avvio automatico, se l'utente l'ha acceso (scripts/avvio-automatico.sh).
ETICHETTA="app.finanze.personale"
PLIST_AGENTE="$HOME/Library/LaunchAgents/$ETICHETTA.plist"
DOMINIO="gui/$(id -u)"
agente_installato() { [ -f "$PLIST_AGENTE" ]; }
agente_attivo() { launchctl print "$DOMINIO/$ETICHETTA" >/dev/null 2>&1; }

# Chi sta occupando la porta. `next start` cambia nome al proprio processo
# (diventa "next-server"), quindi cercarlo per riga di comando non basta.
in_ascolto() { lsof -ti tcp:"$PORTA" -sTCP:LISTEN 2>/dev/null; }

# Avvia il server. Il primo argomento dice se aprire anche il browser: l'avvio
# automatico al login non deve spalancare una finestra a ogni accensione.
avvia_server() {
  apri="$1"

  # Doppio clic quando è già acceso: riapri soltanto il browser. Prendiamo
  # nota di chi è in ascolto, così l'uscita dall'app lo sa fermare anche se
  # a suo tempo l'avevamo avviato in un altro modo.
  if acceso; then
    in_ascolto | head -1 >"$PIDFILE"
    [ "$apri" = "1" ] && open "http://localhost:$PORTA"
    return 0
  fi

  # Se l'avvio automatico è acceso ma il servizio era stato fermato (⌘Q), la
  # via giusta per riaccenderlo è launchd: così torna a ripartire da solo.
  if agente_installato && ! agente_attivo; then
    launchctl bootstrap "$DOMINIO" "$PLIST_AGENTE" 2>/dev/null
    for _ in $(seq 1 60); do
      acceso && break
      sleep 0.5
    done
    if acceso; then
      [ "$apri" = "1" ] && open "http://localhost:$PORTA"
      return 0
    fi
  fi

  if ! command -v node >/dev/null 2>&1; then
    echo "$(data_ora) — Node non trovato" >>"$LOG"
    return 1
  fi

  # Ricompila solo se manca la build o se il codice è stato modificato. Anche
  # il cancello del PIN (proxy.ts) e le librerie (package-lock.json): una build
  # vecchia con un Next.js nuovo sotto non partirebbe, o partirebbe storta.
  if [ ! -f .next/BUILD_ID ] || [ -n "$(find app components lib proxy.ts instrumentation.ts next.config.ts package-lock.json -type f -newer .next/BUILD_ID 2>/dev/null | head -1)" ]; then
    echo "=== $(data_ora) — ricompilo ===" >>"$LOG"
    osascript -e 'display notification "Preparo l'"'"'app, ci vogliono pochi secondi…" with title "Finanze"' >/dev/null 2>&1
    if ! npm run build >>"$LOG" 2>&1; then
      osascript -e 'display notification "Errore in fase di preparazione. Vedi data/avvio.log" with title "Finanze"' >/dev/null 2>&1
      return 1
    fi
  fi

  echo "=== $(data_ora) — avvio ===" >>"$LOG"
  nohup ./node_modules/.bin/next start -H "$INDIRIZZO" -p "$PORTA" >>"$LOG" 2>&1 &
  echo $! >"$PIDFILE"

  for _ in $(seq 1 60); do
    acceso && break
    sleep 0.5
  done

  if acceso; then
    [ "$apri" = "1" ] && open "http://localhost:$PORTA"
    return 0
  fi

  osascript -e 'display notification "Non sono riuscito ad avviare. Vedi data/avvio.log" with title "Finanze"' >/dev/null 2>&1
  return 1
}

case "${1:-start}" in
  indirizzo)
    echo "$INDIRIZZO"
    ;;

  start)
    avvia_server 1 || exit 1
    ;;

  # Lo chiama l'avvio automatico: nessuna finestra, nessun browser.
  silenzioso)
    avvia_server 0 || exit 1
    ;;

  # Lo chiama launchd. Qui il server gira in **primo piano**: launchd tiene
  # d'occhio proprio questo processo e lo fa ripartire se muore. Avviarlo in
  # sottofondo non funzionerebbe: quando lo script finisce, launchd chiude
  # tutto quello che ha lasciato dietro di sé.
  servizio)
    # Se la porta è già occupata (avvio manuale, doppio clic sull'icona) non
    # ne accendiamo un secondo: aspettiamo un minuto e lasciamo che launchd
    # riprovi, così non si finisce in un giro a vuoto.
    if acceso; then
      sleep 60
      exit 0
    fi

    if ! command -v node >/dev/null 2>&1; then
      echo "$(data_ora) — Node non trovato" >>"$LOG"
      sleep 60
      exit 1
    fi

    if [ ! -f .next/BUILD_ID ] || [ -n "$(find app components lib proxy.ts instrumentation.ts next.config.ts package-lock.json -type f -newer .next/BUILD_ID 2>/dev/null | head -1)" ]; then
      echo "=== $(data_ora) — ricompilo ===" >>"$LOG"
      if ! npm run build >>"$LOG" 2>&1; then
        osascript -e 'display notification "Errore in fase di preparazione. Vedi data/avvio.log" with title "Finanze"' >/dev/null 2>&1
        sleep 60
        exit 1
      fi
    fi

    echo "=== $(data_ora) — avvio automatico ===" >>"$LOG"
    # `exec` sostituisce questa shell: il PID resta lo stesso, così lo stop
    # dall'icona nel Dock continua a trovare il processo giusto.
    echo $$ >"$PIDFILE"
    exec ./node_modules/.bin/next start -H "$INDIRIZZO" -p "$PORTA" >>"$LOG" 2>&1
    ;;

  stop)
    # Con l'avvio automatico acceso non basta uccidere il processo: launchd lo
    # rimetterebbe in piedi dopo venti secondi. Va scaricato il servizio, che
    # tornerà comunque al prossimo login (o al prossimo doppio clic sull'icona).
    if agente_attivo; then
      launchctl bootout "$DOMINIO/$ETICHETTA" 2>/dev/null
    fi

    if [ -f "$PIDFILE" ]; then
      kill "$(cat "$PIDFILE")" 2>/dev/null
      rm -f "$PIDFILE"
    fi

    # Verifica: se qualcosa resta in ascolto sulla porta, fermalo. Tocchiamo
    # solo processi node, per non spegnere per sbaglio altro che usa la 4400.
    for _ in 1 2 3 4 5 6; do
      acceso || break
      for pid in $(in_ascolto); do
        case "$(ps -p "$pid" -o comm= 2>/dev/null)" in
          *node*|*next*) kill "$pid" 2>/dev/null ;;
        esac
      done
      sleep 0.5
    done

    if acceso; then
      echo "=== $(data_ora) — attenzione: la porta $PORTA è ancora occupata ===" >>"$LOG"
    else
      echo "=== $(data_ora) — chiuso ===" >>"$LOG"
    fi
    ;;

  stato)
    if acceso; then echo "acceso su http://localhost:$PORTA"; else echo "spento"; fi
    ;;

  *)
    echo "Uso: $0 [start|silenzioso|servizio|stop|stato|indirizzo]" >&2
    exit 2
    ;;
esac
