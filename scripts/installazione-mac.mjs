import fs from "node:fs";
import path from "node:path";

function timestamp(now) {
  return now.toISOString().replaceAll(":", "-").replace(/\.\d{3}Z$/, "Z");
}

export function installaApplicazione(sourceApp, destinationApp, now = new Date()) {
  fs.mkdirSync(path.dirname(destinationApp), { recursive: true });
  let backup = null;
  if (fs.existsSync(destinationApp)) {
    backup = path.join(
      path.dirname(destinationApp),
      `Finanze.backup-${timestamp(now)}.app`,
    );
    fs.renameSync(destinationApp, backup);
  }
  try {
    fs.renameSync(sourceApp, destinationApp);
    return { backup };
  } catch (error) {
    if (backup && !fs.existsSync(destinationApp) && fs.existsSync(backup)) {
      fs.renameSync(backup, destinationApp);
    }
    throw error;
  }
}
