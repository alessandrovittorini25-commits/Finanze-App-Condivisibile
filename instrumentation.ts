/**
 * Next chiama `register()` **una volta sola**, quando il server si accende, e
 * aspetta che finisca prima di servire la prima richiesta. Quindi qui dentro
 * si accende il motore e si torna subito: il lavoro vero lo fa un timer per
 * conto suo, altrimenti l'app resterebbe muta finché non ha finito.
 */
export async function register() {
  // `register` gira anche nel runtime Edge, dove il database non si apre.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Durante `next build` Next avvia dei processi per generare le pagine: lì un
  // motore che chiama le banche non ci deve provare nemmeno.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { avviaMotore } = await import("./lib/motore");
  avviaMotore();
}
