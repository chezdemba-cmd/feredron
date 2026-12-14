import "server-only";
import { getEnv } from "@/lib/env";
import { logError } from "@/server/errors";
import { getJobQueue } from "@/server/jobs/queue";
import { runAfterResponse } from "@/server/jobs/after-response";
import { transcribeMessage } from "./transcription-service";

/**
 * `VoiceJobDispatcher` — déclenche la transcription APRÈS la réponse 200 au
 * webhook Meta (§35, §37). Jamais dans la requête Meta.
 *
 *  - `inline` : exécuté après la réponse via `runAfterResponse` (`after()` →
 *    `waitUntil` sur Vercel, non gelé en serverless) ; l'idempotence
 *    (`VoiceTranscription` unique par `messageId`) rend un rejeu sûr.
 *  - `queue`  : job `VOICE_TRANSCRIBE` en base, traité par le worker.
 */
export type VoiceJobInput = {
  organizationId: string;
  conversationId: string;
  messageId: string;
};

export function dispatchVoiceJob(input: VoiceJobInput): void {
  if (getEnv().VOICE_DISPATCH === "queue") {
    runAfterResponse(
      () =>
        getJobQueue().enqueue({
          type: "VOICE_TRANSCRIBE",
          organizationId: input.organizationId,
          payload: { ...input },
          dedupeParts: [input.messageId, "voice"],
        }),
      (error) =>
        logError("voice.dispatcher.enqueue", error, {
          conversationId: input.conversationId,
        }),
    );
    return;
  }

  runAfterResponse(
    () => transcribeMessage(input),
    (error) => {
      logError("voice.dispatcher.inline", {
        conversationId: input.conversationId,
        error: error instanceof Error ? error.message : "unknown",
      });
    },
  );
}
