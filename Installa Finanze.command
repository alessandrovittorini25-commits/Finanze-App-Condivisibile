#!/bin/bash
set -euo pipefail

PROGETTO="$(cd "$(dirname "$0")" && pwd)"
cd "$PROGETTO"

pausa() {
  echo
  read -r -p "Premi Invio per chiudere…" _
}

errore() {
  echo
  echo "Installazione interrotta. Il progetto scaricato non è stato cancellato."
  pausa
}
trap errore ERR

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Questa versione di Finanze si installa soltanto su Mac."
  pausa
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Prima serve Node.js. Si aprirà la pagina ufficiale: installa la versione LTS e poi riapri questo file."
  open "https://nodejs.org/it/download"
  pausa
  exit 1
fi

echo "1/3 — Installo i componenti…"
npm ci
echo "2/3 — Preparo l'app…"
npm run build
echo "3/3 — Creo Finanze.app…"
FINANZE_DESTINAZIONE="$HOME/Applications" npm run crea-app

echo
echo "Finanze è pronta dentro la cartella Applicazioni del tuo utente."
open "$HOME/Applications/Finanze.app"
pausa
