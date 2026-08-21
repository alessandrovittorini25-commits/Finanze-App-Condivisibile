import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SBLOCCO, gettoneValido } from "@/lib/blocco";

/**
 * Il cancello davanti a tutto.
 *
 * Mettere il controllo del PIN solo in cima alle pagine non basta: le API e
 * soprattutto le *server action* sono indirizzi raggiungibili per conto loro,
 * e chi è sulla stessa Wi-Fi potrebbe chiamarle saltando le pagine. Qui invece
 * passa di qua ogni richiesta, qualunque sia la sua forma.
 *
 * In Next 16 il proxy gira nel runtime Node, quindi può leggere il database
 * per sapere se il PIN è attivo. Con la vecchia middleware su Edge non si
 * poteva, ed era il motivo per cui il controllo stava sparso nelle pagine.
 */
export function proxy(request: NextRequest) {
  if (gettoneValido(request.cookies.get(COOKIE_SBLOCCO)?.value)) return NextResponse.next();

  // Alle richieste che non sono una pagina da guardare — le API, le server
  // action — non si risponde con la schermata di sblocco: si dice di no.
  const percorso = request.nextUrl.pathname;
  if (request.method !== "GET" || percorso.startsWith("/api/")) {
    return new NextResponse("Bloccato: sblocca l'app con il PIN.", { status: 401 });
  }

  return NextResponse.redirect(new URL("/sblocca", request.url));
}

export const config = {
  // Fuori dal cancello restano solo la schermata di sblocco e i file statici,
  // che non contengono niente di tuo.
  matcher: [
    "/((?!sblocca|_next/static|_next/image|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|ico|webmanifest)$).*)",
  ],
};
