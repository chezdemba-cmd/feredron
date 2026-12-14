import "server-only";
import { after } from "next/server";

/**
 * Exécute `task` APRÈS l'envoi de la réponse HTTP, sans qu'elle soit perdue en
 * serverless.
 *
 *  - Dans une requête Next (route handler, Server Action) : `after()` — sur
 *    Vercel, la fonction reste vivante (`waitUntil`) jusqu'à la fin de la
 *    tâche, dans la limite de `maxDuration` de la route. Un simple
 *    `setImmediate` y est gelé dès la réponse envoyée : la réponse IA au
 *    client WhatsApp était alors perdue.
 *  - Hors requête (worker `scripts/worker.ts`, tests) : `after()` lève une
 *    erreur ; on retombe sur une tâche différée in-process (process
 *    long-vivant, donc sans risque de gel).
 */
export function runAfterResponse(
  task: () => Promise<unknown>,
  onError: (error: unknown) => void,
): void {
  const run = () => task().catch(onError);
  try {
    after(run);
    return;
  } catch {
    // Hors du contexte d'une requête Next → repli ci-dessous.
  }
  if (typeof setImmediate === "function") setImmediate(run);
  else setTimeout(run, 0);
}
