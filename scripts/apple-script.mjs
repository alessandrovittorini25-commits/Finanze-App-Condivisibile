function stringaAppleScript(value) {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function creaAppleScript(progetto, servizio) {
  const percorsoProgetto = progetto.replaceAll("\n", " ").replaceAll("\r", " ");

  return `-- Applicazione Finanze. Generata da scripts/crea-app.mjs:
-- per rifarla, lancia "npm run crea-app" dentro ${percorsoProgetto}
use framework "Foundation"

property servizio : ${stringaAppleScript(servizio)}

on esegui(azione)
	set attivita to current application's NSTask's launchedTaskWithLaunchPath:servizio arguments:{azione}
	attivita's waitUntilExit()
	if (attivita's terminationStatus() as integer) is not 0 then error "Servizio non disponibile"
end esegui

on avvisa(messaggio)
	set avviso to current application's NSUserNotification's alloc()'s init()
	avviso's setTitle:"Finanze"
	avviso's setInformativeText:messaggio
	current application's NSUserNotificationCenter's defaultUserNotificationCenter()'s deliverNotification:avviso
end avvisa

on run
	avvia()
end run

-- Clic sull'icona nel Dock mentre è già accesa: riapre il browser.
on reopen
	avvia()
end reopen

on avvia()
	try
		esegui("start")
	on error
		avvisa("Non sono riuscito ad avviare Finanze.")
	end try
end avvia

on quit
	try
		esegui("stop")
	end try
	continue quit
end quit
`;
}
