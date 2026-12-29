import test from "node:test";
import assert from "node:assert/strict";
import { createFirebase, botAccount } from "../src/firebase.mjs";

const ACCOUNT = { email: "sync@example.test", password: "not-a-real-password", apiKey: "test-key" };
function server({ signIn = { status: 200, body: { idToken: "tok.en+1" } } } = {}) {
  const seen = [];
  const fetchImpl = async (url, opts = {}) => {
    seen.push({ url, method: opts.method, body: opts.body });
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return { ok: signIn.status === 200, status: signIn.status, json: async () => signIn.body };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  return { seen, fetchImpl, db: () => seen.filter((r) => !r.url.includes("identitytoolkit")) };
}

test("with an account it signs in once and sends the token on every request", async () => {
  const s = server();
  const fb = createFirebase({ base: "https://db.test", root: "r", fetchImpl: s.fetchImpl, account: ACCOUNT });
  await fb.get("scores");
  await fb.patch("scores", { a: "1-0" });
  await fb.put("last_audit", "x");
  await fb.remove("sync/reply");
  assert.equal(s.seen.length - s.db().length, 1);
  assert.equal(s.seen[0].url, "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test-key");
  assert.deepEqual(JSON.parse(s.seen[0].body), { email: ACCOUNT.email, password: ACCOUNT.password, returnSecureToken: true });
  assert.deepEqual(s.db().map((r) => r.url), ["scores", "scores", "last_audit", "sync/reply"].map((p) => `https://db.test/r/${p}.json?auth=tok.en%2B1`));
});

test("without an account nothing changes", async () => {
  const s = server();
  await createFirebase({ base: "https://db.test", root: "r", fetchImpl: s.fetchImpl }).get("scores");
  assert.deepEqual(s.seen.map((r) => r.url), ["https://db.test/r/scores.json"]);
});

test("a refused sign-in stops before any database request and never shows the password", async () => {
  const s = server({ signIn: { status: 400, body: { error: { message: "INVALID_LOGIN_CREDENTIALS" } } } });
  const fb = createFirebase({ base: "https://db.test", root: "r", fetchImpl: s.fetchImpl, account: ACCOUNT });
  await assert.rejects(fb.get("scores"), (e) => {
    assert.match(e.message, /INVALID_LOGIN_CREDENTIALS/);
    assert.ok(!e.message.includes(ACCOUNT.password) && !e.message.includes(ACCOUNT.email));
    return true;
  });
  assert.equal(s.db().length, 0);
});

test("a failed database request does not put the token in the error", async () => {
  const fb = createFirebase({ base: "https://db.test", root: "r", account: ACCOUNT, fetchImpl: async (url) =>
    url.includes("identitytoolkit") ? { ok: true, status: 200, json: async () => ({ idToken: "secret-token" }) } : { ok: false, status: 401 } });
  await assert.rejects(fb.patch("scores", {}), (e) => e.message === "Firebase PATCH scores -> HTTP 401");
});

test("the account comes from the environment only when both values are set", () => {
  assert.equal(botAccount({}), null);
  assert.equal(botAccount({ FIREBASE_BOT_EMAIL: "a@b.test" }), null);
  const env = { FIREBASE_BOT_EMAIL: "a@b.test", FIREBASE_BOT_PASSWORD: "p" };
  const account = botAccount(env);
  assert.deepEqual([account.email, account.password], ["a@b.test", "p"]);
  assert.match(account.apiKey, /^AIza/);
  assert.deepEqual(env, {}, "removed so child processes do not inherit them");
});
