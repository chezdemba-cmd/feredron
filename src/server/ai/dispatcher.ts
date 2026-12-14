import "server-only";
import { getEnv } from "@/lib/env";
import { logError } from "@/server/errors";
import { getJobQueue } from "@/server/jobs/queue";
import { runAfterResponse } from "@/server/jobs/after-response";
import { handleInboundForAi, type InboundAiInput } from "./whatsapp-ai-service";

/**
 * `AiJobDispatcher` — abstraction du déclenchement du traitement IA après un
 * webhook WhatsApp. Le webhook NE DOIT PAS attendre le LLM (§48).
 *
 *  - `inline`  : exécuté après la réponse HTTP via `runAfterResponse` (`after()`
 *    de Next → `waitUntil` sur Vercel, donc non gelé en serverless). L'idempotence
 *    (`AiRun` unique par message) reste la protection en cas de rejeu.
 *  - `queue`   : job `AI_PROCESS` en base, traité par le worker / la route
 *    `/api/internal/jobs/run` (l'enqueue lui-même passe par `after()`).
 */
export function dispatchInboundAi(input: InboundAiInput): void {
  const mode = getEnv().AI_DISPATCH;

  if (mode === "queue") {
    runAfterResponse(
      () =>
        getJobQueue().enqueue({
          type: "AI_PROCESS",
          organizationId: input.organizationId,
          payload: {
            organizationId: input.organizationId,
            conversationId: input.conversationId,
            messageId: input.messageId,
          },
          dedupeParts: [input.messageId, "ai"],
        }),
      (error) =>
        logError("ai.dispatcher.enqueue", error, { conversationId: input.conversationId }),
    );
    return;
  }

  runAfterResponse(
    () => handleInboundForAi(input),
    (error) => {
      logError("ai.dispatcher.inline", {
        conversationId: input.conversationId,
        error: error instanceof Error ? error.message : "unknown",
      });
    },
  );
}
