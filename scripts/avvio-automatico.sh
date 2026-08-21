#!/bin/bash
# Fa partire Finanze da sola, senza doppio clic: utile per usarla dal telefono
# senza andare a toccare il Mac.
#
#   ./scripts/avvio-automatico.sh          → accende l'avvio automatico
#   ./scripts/avvio-automatico.sh spegni   → lo toglie
#
# Non serve la password: è un "LaunchAgent" dell'utente, non un servizio di
# sistema. Parte al login e ogni minuto controlla che il server sia in piedi,
# così torna su da solo anche dopo un riavvio o un risveglio dallo stop.
set -u

PROGETTO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ETICHETTA="app.finanze.personale"
PLIST="$HOME/Library/LaunchAgents/$ETICHETTA.plist"
DOMINIO="gui/$(id -u)"

spegni() {
  launchctl bootout "$DOMINIO/$ETICHETTA" 2>/dev/null
  rm -f "$PLIST"
  echo "Avvio automatico tolto. Finanze riparte solo con il doppio clic sull'icona."
}

if [ "${1:-accendi}" = "spegni" ]; then
  spegni
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents"

cat >"$PLIST" <<PLISTFILE
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$ETICHETTA</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$PROGETTO/scripts/servizio.sh</string>
    <string>servizio</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <!-- Il server gira in primo piano: se si spegne, launchd lo riaccende. -->
  <key>KeepAlive</key>
  <true/>
  <!-- Almeno 20 secondi fra un tentativo e l'altro, per non impazzire se
       qualcosa è rotto davvero. -->
  <key>ThrottleInterval</key>
  <integer>20</integer>
  <key>ProcessType</key>
  <string>Adaptive</string>
  <key>WorkingDirectory</key>
  <string>$PROGETTO</string>
  <key>StandardOutPath</key>
  <string>$PROGETTO/data/avvio.log</string>
  <key>StandardErrorPath</key>
  <string>$PROGETTO/data/avvio.log</string>
</dict>
</plist>
PLISTFILE

# `bootout` prima di `bootstrap`: se c'era già una versione vecchia va sostituita.
launchctl bootout "$DOMINIO/$ETICHETTA" 2>/dev/null
if launchctl bootstrap "$DOMINIO" "$PLIST" 2>/dev/null; then
  launchctl kickstart "$DOMINIO/$ETICHETTA" 2>/dev/null
  echo "Avvio automatico acceso."
  echo "Finanze parte da sola al login e resta accesa finché il Mac è sveglio."
  echo "Per toglierlo: ./scripts/avvio-automatico.sh spegni"
else
  echo "Non sono riuscito a registrarlo. Controlla $PLIST" >&2
  exit 1
fi
