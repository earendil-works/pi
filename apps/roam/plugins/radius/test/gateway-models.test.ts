// When Radius's models ask the gateway (`gateway-models.ts`), on the real server against the stand-in Radius with the
// clock moved forward (`Date.now` mocked): a saved list older than four hours is checked as the object activates after a
// restart, a newer one only at a Refresh; a background check that fails keeps the list in place and is reported, also
// at the first check of a sign-in without a list; nothing is checked while the Pi must sign in again, and a due check
// runs once its sign-in is usable again (the same sign-in); and how long the schedule waits: four hours after a check, a
// quarter of an hour after a failed one.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { MODELS_REFRESH_MS, MODELS_RETRY_MS, savedDueAt } from "../gateway-models.ts";
import { gatewayModel } from "./radius.ts";
import { accessUntil, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;
let next: TestServer | undefined;

/** A server against the stand-in for each case of the `describe` it is called in. */
function eachWithServer(): void {
	beforeEach(async () => {
		w = await radiusWorld();
	});
	afterEach(async () => {
		await next?.close(context);
		next = undefined;
		await w?.close();
	});
}

/** Signs in and waits until the gateway's list is fetched: when it was. */
async function signedInListed(): Promise<number> {
	await w.signIn();
	return w.holdingModels(async (ref, ctx) => {
		const at = await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("fetched", ctx));
		assert.ok(at.kind === "refreshed");
		return at.at;
	});
}

/** Moves the clock `ms` forward for the rest of case `t`. */
function later(t: TestContext, ms: number): void {
	const now = Date.now.bind(Date);
	t.mock.method(Date, "now", () => now() + ms);
}

/** The lines the server reported on stderr in case `t` from now on. */
function reports(t: TestContext): () => string[] {
	const reported = t.mock.method(console, "error");
	return () => reported.mock.calls.map(({ arguments: [line] }) => String(line));
}

describe("a restart", () => {
	eachWithServer();

	it("checks a saved list older than four hours as the object activates", async (t) => {
		w.radius.models = [gatewayModel("org-old")];
		const fetched = await signedInListed();
		const asked = w.radius.configs();
		w.radius.models = [gatewayModel("org-new")];
		later(t, MODELS_REFRESH_MS + 60_000);
		next = await w.t.restart(context);
		await w.holdingModels(async (ref, ctx) => {
			await until(
				ref.modelsRefreshedAt,
				(at) => at.kind === "refreshed" && at.at > fetched,
				within("checked again", ctx),
			);
			assert.deepEqual(
				ref.models.value.rows.map(({ model }) => model),
				["org-new"],
			);
		}, next);
		assert.equal(w.radius.configs(), asked + 1, "asked once");
	});

	it("checks a newer saved list only when asked", async (t) => {
		await signedInListed();
		const asked = w.radius.configs();
		later(t, MODELS_REFRESH_MS - 60 * 60_000);
		next = await w.t.restart(context);
		await w.holdingModels(async (ref, ctx) => {
			await withTicks(ref, "manage")!.refreshModels({}, ctx);
		}, next);
		assert.equal(w.radius.configs(), asked + 1, "the Refresh's check alone");
	});
});

describe("a background check that fails", () => {
	eachWithServer();

	it("keeps the list in place and is reported", async (t) => {
		w.radius.models = [gatewayModel("org-kept")];
		const fetched = await signedInListed();
		w.radius.configDown = true;
		const asked = w.radius.configs();
		const reported = reports(t);
		later(t, MODELS_REFRESH_MS + 60_000);
		next = await w.t.restart(context);
		await w.holdingModels(async (ref) => {
			await eventually(
				async () => reported(),
				(lines) => lines.some((line) => line.includes("radius: Radius's models were not refreshed")),
			);
			assert.ok(w.radius.configs() > asked, "the gateway was asked");
			assert.deepEqual(
				ref.models.value.rows.map(({ model }) => model),
				["org-kept"],
				"kept",
			);
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "refreshed", at: fetched }, "its time kept");
		}, next);
		assert.ok(!reported().some((line) => line.includes("sentinel-bearer")), "the bearer never reported");
	});

	it("leaves a sign-in without a list on pi-ai's shipped one, and is reported", async (t) => {
		w.radius.configDown = true;
		const reported = reports(t);
		await w.signIn();
		await w.holdingModels(async (ref) => {
			await eventually(
				async () => reported(),
				(lines) => lines.some((line) => line.includes("radius: Radius's models were not refreshed")),
			);
			assert.deepEqual(ref.models.value.rows, [], "pi-ai ships no Radius models for this gateway");
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "never" });
		});
	});
});

describe("a sign-in that must sign in again", () => {
	eachWithServer();

	it("is checked by nothing until it is usable again, then at once when due", async (t) => {
		// Access tokens that expire at once: each bearer asked for needs a refresh.
		w.radius.oauth.expiresIn = 0;
		const fetched = await signedInListed();
		const access = (await accessUntil(w.t, (now) => now !== undefined, "signed in"))!;
		const reported = reports(t);
		// Named in the case's body (a wait begun inside the host's root is not its): a timed-out case prints it.
		const onceUsable = within("checked once usable", context);
		await w.holdingModels(async (ref, ctx) => {
			const asked = w.radius.configs();
			w.radius.oauth.refuseRefresh = true;
			await assert.rejects(access.token(ctx), "the refresh refused");
			await until(ref.info, ({ status }) => status === "signInAgain", within("its session ended", ctx));
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "none" }, "nothing to refresh");
			// The list's four hours are over: due, but not while the Pi must sign in again.
			later(t, MODELS_REFRESH_MS + 60_000);
			assert.equal(w.radius.configs(), asked, "not checked");
			w.radius.oauth.refuseRefresh = false;
			// The same sign-in works again at its next bearer (its cool-down is over on the moved clock).
			await access.token(ctx);
			await until(ref.modelsRefreshedAt, (at) => at.kind === "refreshed" && at.at > fetched, onceUsable);
			assert.equal(w.radius.configs(), asked + 1, "one check, once usable");
		});
		assert.ok(
			!reported().some((line) => line.includes("radius: Radius's models were not refreshed")),
			"no check while it had to sign in again",
		);
	});
});

describe("the schedule", () => {
	it("checks a saved list four hours after its check, at once without one", () => {
		assert.equal(savedDueAt(undefined), 0);
		assert.equal(savedDueAt({ models: [], checkedAt: 0 }), 0, "never checked");
		assert.equal(savedDueAt({ models: [], checkedAt: 1_000 }), 1_000 + MODELS_REFRESH_MS);
	});

	it("waits four hours after a check, a quarter of an hour after a failed one", () => {
		assert.equal(MODELS_REFRESH_MS, 4 * 60 * 60_000);
		assert.equal(MODELS_RETRY_MS, 15 * 60_000);
	});
});
