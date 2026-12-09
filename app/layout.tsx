import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { BottomNav, MobileHeader, Sidebar } from "@/components/Nav";
import { leggiDormienti } from "@/lib/dormienti";
import SchermataBlocco from "@/components/SchermataBlocco";
import SchermoPrivato from "@/components/SchermoPrivato";
import { sbloccato } from "@/lib/blocco";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Finanze",
  description: "Spese, entrate e investimenti in un unico posto.",
  applicationName: "Finanze",
  appleWebApp: { capable: true, title: "Finanze", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0d14" },
  ],
};

/**
 * Applica il tema prima che la pagina venga disegnata, così aprendo l'app
 * di notte non si vede il lampo bianco.
 */
const THEME_SCRIPT = `try{var t=localStorage.getItem('finanze-tema');
if(t==='scuro'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){
document.documentElement.classList.add('dark')}}catch(e){}`;

/**
 * Sfoca i numeri prima del primo disegno. Deve stare qui, in uno script che
 * blocca: se lo facesse React dopo l'aggancio, ci sarebbe mezzo secondo in cui
 * i saldi si vedono — cioè tutto il tempo che serve a un occhio indiscreto.
 */
const PRIVATO_SCRIPT = `try{if(localStorage.getItem('finanze-schermo-privato')!=='0'){
document.documentElement.classList.add('privato')}}catch(e){}`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Il controllo sta qui e non in un middleware: quello gira su un runtime
  // che non può aprire il database, e il PIN sta nel database.
  const aperto = await sbloccato();
  // Si legge solo a schermo aperto: a PIN chiuso non c'è barra da disegnare, e
  // il database non va toccato prima di sapere chi sta guardando.
  const dormienti = aperto ? leggiDormienti() : [];

  return (
    <html
      lang="it"
      className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PRIVATO_SCRIPT }} />
      </head>
      {!aperto ? (
        <body className="min-h-dvh">
          <SchermataBlocco />
        </body>
      ) : (
        <body className="min-h-dvh">
          {/* Tutto il contenuto sta qui dentro: è questo che si sfoca. Il
              pulsante «Tocca per mostrare» resta fuori, altrimenti sarebbe
              sfocato anche lui. */}
          <div id="contenuto" className="min-h-dvh">
            <Sidebar dormienti={dormienti} />
            <div className="flex min-h-dvh flex-col md:pl-60">
              <MobileHeader />
              {/* `pb-36` sul telefono: sotto ci sono la barra di navigazione **e** il
              pulsante «+», che insieme occupano più dei 112px di prima e
              coprivano l'ultima riga di ogni elenco. */}
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-36 pt-4 md:px-8 md:pb-12 md:pt-8">
                {children}
              </main>
            </div>
            <BottomNav dormienti={dormienti} />
          </div>
          <SchermoPrivato />
        </body>
      )}
    </html>
  );
}
