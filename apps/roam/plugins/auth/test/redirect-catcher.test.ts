// The redirect catcher (`redirect-catcher.ts`): which requests it catches by the attempt's browser origin (a loopback
// flow only on a loopback http origin with a port, an `any` flow there or on https, an `exact` one never, no state
// never); the address it gives is Pi's callback on that origin; a return matched there resolves the wait with the
// address the browser reached, a denial as that address with the denial; the flow's abort or the attempt's end closes
// it. The matching itself (state, origin, path, once) is `OAuthReturns`' (`oauth-returns.test.ts`).

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { AuthRedirectAccepts } from "@earendil-works/pi-roam/v1";
import { OAUTH_CALLBACK_PATH } from "../contract.server.ts";
import { OAuthReturns } from "../oauth-returns.ts";
import { redirectCatcher } from "../redirect-catcher.ts";

const LOCAL = "http://127.0.0.1:8788";
const STATE = "state-1";

let returns: OAuthReturns;
let attempt: AbortController;
let flow: AbortController;

beforeEach(() => {
	returns = new OAuthReturns();
	attempt = new AbortController();
	flow = new AbortController();
});

/** What the catcher of an attempt from `origin` answers `accepts`, with `state` (fresh by default; `null`: none). */
function ask(origin: string, accepts: AuthRedirectAccepts, state: string | null = crypto.randomUUID()) {
	const catcher = redirectCatcher(origin, returns, attempt.signal);
	return catcher({ accepts, ...(state === null ? {} : { state }), signal: flow.signal });
}

/** The browser's return to `origin`'s callback with `query`. */
function back(origin: string, query: string) {
	return returns.receive({ origin, path: OAUTH_CALLBACK_PATH, query: new URLSearchParams(query) });
}

describe("which redirects it catches", () => {
	it("catches a loopback flow's redirect on a loopback http origin with a port, on Pi's callback there", async () => {
		for (const origin of [LOCAL, "http://localhost:8788"]) {
			assert.equal((await ask(origin, { type: "loopback" }))?.uri, `${origin}${OAUTH_CALLBACK_PATH}`);
		}
		assert.equal(
			(await ask(LOCAL, { type: "loopback", path: OAUTH_CALLBACK_PATH }))?.uri,
			`${LOCAL}${OAUTH_CALLBACK_PATH}`,
		);
	});

	it("leaves a loopback flow to listen itself on any other origin, or when it needs another path", async () => {
		for (const origin of ["https://pi.example.test", "http://localhost", "http://[::1]:8788", "http://pi.lan:8788"]) {
			assert.equal(await ask(origin, { type: "loopback" }), undefined, origin);
		}
		assert.equal(await ask(LOCAL, { type: "loopback", path: "/oauth/callback" }), undefined);
	});

	it("catches an `any` flow's redirect on a loopback or https origin", async () => {
		assert.equal((await ask(LOCAL, { type: "any" }))?.uri, `${LOCAL}${OAUTH_CALLBACK_PATH}`);
		const https = "https://pi.example.test";
		assert.equal((await ask(https, { type: "any" }))?.uri, `${https}${OAUTH_CALLBACK_PATH}`);
		assert.equal(await ask("http://pi.lan:8788", { type: "any" }), undefined);
	});

	it("never catches an exact address or a flow without state", async () => {
		assert.equal(await ask(LOCAL, { type: "exact", uri: "http://localhost:1455/auth/callback" }), undefined);
		assert.equal(await ask(LOCAL, { type: "loopback" }, null), undefined);
	});
});

describe("what the flow gets", () => {
	it("resolves the wait with the address the browser reached", async () => {
		const caught = await ask(LOCAL, { type: "loopback" }, STATE);
		assert.equal(back(LOCAL, `state=${STATE}&code=one%2Btwo&iss=https%3A%2F%2Fissuer.test`), "received");
		const reached = new URL((await caught?.wait()) ?? "");
		assert.equal(`${reached.origin}${reached.pathname}`, `${LOCAL}${OAUTH_CALLBACK_PATH}`);
		assert.deepEqual(Object.fromEntries(reached.searchParams), {
			code: "one+two",
			state: STATE,
			iss: "https://issuer.test",
		});
	});

	it("gives a denial as the address with the denial, the provider's words left out", async () => {
		const caught = await ask(LOCAL, { type: "loopback" }, STATE);
		assert.equal(back(LOCAL, `state=${STATE}&error=access_denied&error_description=Nope`), "denied");
		assert.equal(await caught!.wait(), `${LOCAL}${OAUTH_CALLBACK_PATH}?state=${STATE}&error=access_denied`);
	});

	it("closes when the flow stops waiting or the attempt ends", async () => {
		for (const end of ["flow", "attempt"] as const) {
			flow = new AbortController();
			attempt = new AbortController();
			const caught = await ask(LOCAL, { type: "loopback" }, STATE);
			(end === "flow" ? flow : attempt).abort();
			await assert.rejects(caught!.wait(), /ended/);
			assert.equal(back(LOCAL, `state=${STATE}&code=one`), "invalid");
		}
	});
});
