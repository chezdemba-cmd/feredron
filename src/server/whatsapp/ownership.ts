import "server-only";
import { logError } from "@/server/errors";

/**
 * Vérifie auprès de Meta que le `phoneNumberId` fourni par le client est bien
 * accessible avec le token de l'organisation (et rattaché au WABA indiqué).
 *
 * Indispensable : le tenant d'un webhook entrant est déterminé par
 * `phoneNumberId` (unique en base). Sans cette vérification, une organisation
 * pourrait enregistrer le numéro d'une autre et recevoir ses messages clients.
 */
export type PhoneOwnershipResult =
  | { ok: true; displayPhoneNumber: string | null; verifiedName: string | null }
  | { ok: false; errorMessage: string };

type GraphPhone = {
  id?: string;
  display_phone_number?: string;
  verified_name?: string;
};

const FIELDS = "id,display_phone_number,verified_name";

async function graphGet<T>(url: URL, accessToken: string): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, data };
}

export async function verifyPhoneNumberOwnership(input: {
  phoneNumberId: string;
  businessAccountId?: string | null;
  accessToken: string;
  graphVersion: string;
}): Promise<PhoneOwnershipResult> {
  const phoneNumberId = input.phoneNumberId.trim();
  const wabaId = input.businessAccountId?.trim() || null;
  const base = `https://graph.facebook.com/${input.graphVersion}`;
  const refused: PhoneOwnershipResult = {
    ok: false,
    errorMessage:
      "Ce numéro WhatsApp n'est pas accessible avec ce compte Meta. Vérifiez le Phone Number ID, le WABA et le token.",
  };

  try {
    if (wabaId) {
      // Le numéro doit figurer parmi ceux du WABA, lu avec le token fourni.
      const url = new URL(`${base}/${encodeURIComponent(wabaId)}/phone_numbers`);
      url.searchParams.set("fields", FIELDS);
      url.searchParams.set("limit", "100");
      const { ok, data } = await graphGet<{ data?: GraphPhone[] }>(url, input.accessToken);
      if (!ok) return refused;
      const match = data.data?.find((p) => p.id === phoneNumberId);
      if (!match) return refused;
      return {
        ok: true,
        displayPhoneNumber: match.display_phone_number ?? null,
        verifiedName: match.verified_name ?? null,
      };
    }

    // Sans WABA : le token doit au minimum pouvoir lire ce numéro.
    const url = new URL(`${base}/${encodeURIComponent(phoneNumberId)}`);
    url.searchParams.set("fields", FIELDS);
    const { ok, data } = await graphGet<GraphPhone>(url, input.accessToken);
    if (!ok || data.id !== phoneNumberId) return refused;
    return {
      ok: true,
      displayPhoneNumber: data.display_phone_number ?? null,
      verifiedName: data.verified_name ?? null,
    };
  } catch (error) {
    logError("whatsapp.verifyPhoneNumberOwnership", error);
    return {
      ok: false,
      errorMessage: "Impossible de joindre l'API Meta pour vérifier le numéro WhatsApp.",
    };
  }
}
