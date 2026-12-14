// OAuth returns match origin, pathname and state, validate before claiming, and detach on delivery or cancellation.

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { beforeEach, describe, it } from "node:test";
import { OAuthReturns } from "../oauth-returns.ts";

const ORIGIN = "https://pi.example.test:8443";
const PATH = "/callback";
const ATTEMPT = { state: "attempt", redirectUrl: `${ORIGIN}${PATH}` };

function returned(query = "state=attempt&code=once") {
	return { origin: ORIGIN, path: PATH, query: new URLSearchParams(query) };
}

describe("OAuth returns", () => {
	let returns: OAuthReturns;
	let controller: AbortController;

	beforeEach(() => {
		returns = new OAuthReturns();
		controller = new AbortController();
	});

	it("delivers the code and issuer once, and detaches from cancellation", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		const result = returned("state=attempt&code=one%2Btwo&iss=https%3A%2F%2Fissuer.example.test&extension=ignored");
		assert.equal(returns.receive(result), "received");
		assert.equal(returns.receive(result), "invalid");
		assert.deepEqual(await response, { code: "one+two", state: "attempt", iss: "https://issuer.example.test" });
		assert.deepEqual(getEventListeners(controller.signal, "abort"), []);
	});

	it("uses the exact transport origin and pathname and the registered state", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		const result = returned();
		for (const wrong of [
			{ ...result, origin: "http://pi.example.test:8443" },
			{ ...result, origin: "https://another.example.test:8443" },
			{ ...result, origin: "https://pi.example.test" },
			{ ...result, path: "/%63allback" },
			{ ...result, path: "/callback/" },
			returned("state=unknown&code=once"),
		]) {
			assert.equal(returns.receive(wrong), "invalid");
		}
		assert.equal(returns.receive(result), "received");
		assert.deepEqual(await response, { code: "once", state: "attempt" });
	});

	it("does not claim a return with duplicate parameters", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		for (const query of [
			"state=attempt&st%61te=attempt&code=once",
			"state=attempt&code=once&code=once",
			"state=attempt&code=once&iss=one&iss=two",
			"state=attempt&code=once&extension=one&extension=two",
			"state=attempt&error=access_denied&error=access_denied",
			"state=attempt&error=access_denied&error_description=one&error_description=two",
			"state=attempt&error=access_denied&error_uri=/one&error_uri=/two",
		]) {
			assert.equal(returns.receive(returned(query)), "invalid", query);
		}
		assert.equal(returns.receive(returned()), "received");
		assert.deepEqual(await response, { code: "once", state: "attempt" });
	});

	it("does not claim a malformed success or error", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		for (const query of [
			"code=once",
			"state=&code=once",
			"state=attempt",
			"state=attempt&code=",
			"state=attempt&code=once&iss=",
			"state=attempt&error=",
			"state=attempt&error=%20",
			"state=attempt&error=%00",
			"state=attempt&code=once&error=access_denied",
			"state=attempt&code=once&error_description=Denied",
			"state=attempt&code=once&error_uri=/help",
			"state=attempt&error=access_denied&error_description=",
			"state=attempt&error=access_denied&error_description=%0A",
			"state=attempt&error=access_denied&error_uri=",
			"state=attempt&error=access_denied&error_uri=not%20a%20URI",
		]) {
			assert.equal(returns.receive(returned(query)), "invalid", query);
		}
		assert.equal(returns.receive(returned()), "received");
		assert.deepEqual(await response, { code: "once", state: "attempt" });
	});

	it("claims a valid denial once without passing on the provider's text", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		const result = returned("state=attempt&error=access_denied&error_description=Not+approved&error_uri=/help");
		assert.equal(returns.receive(result), "denied");
		assert.equal(returns.receive(result), "invalid");
		assert.equal(returns.receive(returned()), "invalid");
		assert.equal(await response, null);
		assert.deepEqual(getEventListeners(controller.signal, "abort"), []);
	});

	it("rejects registration of a state already pending without replacing its wait", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		assert.throws(() => returns.expect(ATTEMPT, new AbortController().signal), /already pending/);
		assert.equal(returns.receive(returned()), "received");
		assert.deepEqual(await response, { code: "once", state: "attempt" });
	});

	it("closes only the handle's own wait, even when closed again after the entry was removed", async () => {
		const old = returns.expect(ATTEMPT, controller.signal);
		old.close();
		assert.equal(await old.response, null);
		assert.equal(returns.receive(returned()), "invalid");
		assert.deepEqual(getEventListeners(controller.signal, "abort"), []);
		const next = returns.expect(ATTEMPT, new AbortController().signal);
		old.close();
		assert.equal(returns.receive(returned()), "received");
		assert.deepEqual(await next.response, { code: "once", state: "attempt" });
	});

	it("aborts a pending wait and refuses the return as soon as the signal aborts", async () => {
		controller.signal.addEventListener("abort", () => assert.equal(returns.receive(returned()), "invalid"), {
			once: true,
		});
		const { response } = returns.expect(ATTEMPT, controller.signal);
		controller.abort();
		assert.equal(await response, null);
		assert.equal(returns.receive(returned()), "invalid");
		assert.deepEqual(getEventListeners(controller.signal, "abort"), []);
	});

	it("does not register an already-aborted wait", async () => {
		const { response, close } = returns.expect(ATTEMPT, AbortSignal.abort());
		assert.equal(await response, null);
		assert.equal(returns.receive(returned()), "invalid");
		close();
	});

	it("keeps each receiver's pending state private to its facet", async () => {
		const { response } = returns.expect(ATTEMPT, controller.signal);
		assert.equal(new OAuthReturns().receive(returned()), "invalid");
		assert.equal(returns.receive(returned()), "received");
		assert.deepEqual(await response, { code: "once", state: "attempt" });
	});
});
