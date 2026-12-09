export type FilePrivacy = { path: string; content: string | null };
export type ProblemaPrivacy = { path: string; type: string };

const cartellaDati = /(^|\/)data(\/|$)/i;
const fileLocale = /(^|\/)(\.env[^/]*|\.claude|CLAUDE\.md|AGENTS\.md)(\/|$)/i;
const fileSensibile = /\.(db|sqlite|sqlite3|pem|key|p12|pfx|backup|crt|cer|cert)$/i;
const percorsoMac = /\/Users\/[A-Za-z0-9._-]+\//;
const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const iban = /\bIT[0-9]{2}[A-Z][0-9A-Z]{22}\b/;
/** L'IBAN di esempio delle guide bancarie italiane: nei test è ammesso. */
const IBAN_DI_ESEMPIO = "IT60X0542811101000000123456";
const wallet = /\bbc1[ac-hj-np-z02-9]{20,}\b/i;
const githubToken = new RegExp("gh" + "[pousr]_[A-Za-z0-9]{30,}");
const githubFineGrainedToken = new RegExp("github_pat_" + "[A-Za-z0-9_]{20,}");
const telegramToken = new RegExp("[0-9]{8,10}:" + "[A-Za-z0-9_-]{30,}");
const privateKey = new RegExp("-----BEGIN " + "[A-Z ]*PRIVATE KEY-----");

export function problemiPrivacy(
  files: FilePrivacy[],
  terminiPersonali: string[] = [],
): ProblemaPrivacy[] {
  const result: ProblemaPrivacy[] = [];
  for (const file of files) {
    const path = file.path.replaceAll("\\", "/");
    if (cartellaDati.test(path) || fileSensibile.test(path)) {
      result.push({ path, type: "file-dati" });
      continue;
    }
    if (fileLocale.test(path)) {
      result.push({ path, type: "configurazione-locale" });
      continue;
    }
    if (file.content === null) continue;
    const content = file.content;
    if (percorsoMac.test(content)) result.push({ path, type: "percorso-personale" });
    if (email.test(content)) result.push({ path, type: "email" });
    if (iban.test(content.replaceAll(IBAN_DI_ESEMPIO, ""))) result.push({ path, type: "iban" });
    if (wallet.test(content)) result.push({ path, type: "wallet" });
    if (
      githubToken.test(content) ||
      githubFineGrainedToken.test(content) ||
      telegramToken.test(content) ||
      privateKey.test(content)
    ) {
      result.push({ path, type: "credenziale" });
    }
    const lower = content.toLocaleLowerCase("it");
    if (terminiPersonali.some((termine) => lower.includes(termine.toLocaleLowerCase("it")))) {
      result.push({ path, type: "termine-personale" });
    }
  }
  return result.filter(
    (problema, index, tutti) =>
      tutti.findIndex((altro) => altro.path === problema.path && altro.type === problema.type) ===
      index,
  );
}
