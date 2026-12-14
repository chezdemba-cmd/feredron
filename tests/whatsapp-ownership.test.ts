import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { verifyPhoneNumberOwnership } from "../src/server/whatsapp/ownership.ts";
import { runAfterResponse } from "../src/server/jobs/after-response.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { url: string; auth: string | null };

function mockFetch(status: number, body: unknown, calls: Call[] = []) {
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), auth: headers.get("authorization") });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return calls;
}

const base = { accessToken: "tok", graphVersion: "v23.0" };

test("WABA fourni : numéro présent dans /{waba}/phone_numbers → ok + infos Meta", async () => {
  const calls = mockFetch(200, {
    data: [
      { id: "111", display_phone_number: "+223 70 00 00 00", verified_name: "Boutique A" },
      { id: "222" },
    ],
  });
  const r = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111", businessAccountId: "999" });
  assert.deepEqual(r, { ok: true, displayPhoneNumber: "+223 70 00 00 00", verifiedName: "Boutique A" });
  assert.match(calls[0]?.url ?? "", /\/v23\.0\/999\/phone_numbers\?/);
  assert.equal(calls[0]?.auth, "Bearer tok");
});

test("WABA fourni : numéro d'une autre entreprise (absent du WABA) → refusé", async () => {
  mockFetch(200, { data: [{ id: "222" }] });
  const r = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111", businessAccountId: "999" });
  assert.equal(r.ok, false);
});

test("WABA fourni : token sans accès au WABA (erreur Graph) → refusé", async () => {
  mockFetch(400, { error: { message: "Unsupported get request" } });
  const r = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111", businessAccountId: "999" });
  assert.equal(r.ok, false);
});

test("sans WABA : le token doit pouvoir lire le numéro lui-même", async () => {
  const calls = mockFetch(200, { id: "111", verified_name: "Boutique A" });
  const ok = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111" });
  assert.equal(ok.ok, true);
  assert.match(calls[0]?.url ?? "", /\/v23\.0\/111\?/);

  mockFetch(400, { error: { message: "no permission" } });
  const ko = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111" });
  assert.equal(ko.ok, false);
});

test("Meta injoignable → refusé avec message explicite (jamais accepté par défaut)", async () => {
  globalThis.fetch = (async () => {
    throw new Error("network down");
  }) as typeof fetch;
  const r = await verifyPhoneNumberOwnership({ ...base, phoneNumberId: "111", businessAccountId: "999" });
  assert.equal(r.ok, false);
});

test("runAfterResponse hors requête Next : repli différé, tâche exécutée, erreur capturée", async () => {
  let ran = false;
  let caught: unknown = null;
  await new Promise<void>((resolve) => {
    runAfterResponse(
      async () => {
        ran = true;
        throw new Error("boom");
      },
      (e) => {
        caught = e;
        resolve();
      },
    );
    assert.equal(ran, false, "la tâche ne doit pas tourner de façon synchrone");
  });
  assert.equal(ran, true);
  assert.ok(caught instanceof Error);
});
