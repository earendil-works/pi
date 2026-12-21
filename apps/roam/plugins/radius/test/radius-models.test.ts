// Radius's models in Pi (`radius-models.ts`) as the gateway lists them, on the real server against the stand-in
// Radius (a gateway other than Radius's own, where pi-ai ships no Radius models): the list `/v1/config` answers for
// the sign-in is offered after sign-in, its summaries and definitions with the gateway's base URL, and when it was
// fetched, its image and classifier models apart from the rows (`ModelDefinitions`' `typed`), each defined; a Refresh shows a model the organization turned on and drops one it turned off; a failed Refresh answers
// its error and keeps the list; a model Pi Roam can't use or an id listed again is left out of the list saved and
// shown, the rest kept; a list none of whose models is usable is a failed check, as is a gateway that doesn't answer
// within its deadline (a Refresh answers it, a background check reports it); the object's end
// stops a check waiting at the gateway at once; without a usable sign-in nothing is refreshed and a Refresh is
// refused; a restart shows the saved list without asking the gateway; a new sign-in never shows the old one's list;
// a refresh that ends after a sign-in again shows nothing of it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import { ids, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { deadlines, eventually } from "../../../test/until.ts";
import { RadiusAccountSignIn } from "../account-sign-in.ts";
import { RadiusModels } from "../contract.ts";
import { GATEWAY_MS } from "../gateway-models.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { type GatewayModel, gatewayModel } from "./radius.ts";
import { RADIUS_BUILT_INS, type RadiusWorld, radiusWorld } from "./radius-world.ts";

// Each case gets its own Pi: the sign-in and the models it keeps are shared by the whole server.
const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);
let w: RadiusWorld;
let next: TestServer | undefined;

beforeEach(async () => {
	w = await radiusWorld({ leaveOut });
});

afterEach(async () => {
	await next?.close(context);
	next = undefined;
	await w?.close();
});

/** The one thing of Radius's models in Pi. */
function provider() {
	return thingIdFor(w.pi, RadiusModels, MODELS_KEY);
}

/** Runs `fn` with Radius's models held by the owner once their list was fetched: when it was. */
function holdingListed<T>(
	fn: (ref: Reference<typeof RadiusModels.contract>, ctx: Ctx<PiRoamPrincipal>, fetched: number) => Promise<T>,
): Promise<T> {
	return w.holdingModels(async (ref, ctx) => {
		const at = await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("fetched", ctx));
		return fn(ref, ctx, at.kind === "refreshed" ? at.at : 0);
	});
}

/** The ids `ref` lists now. */
function idsOf(ref: Reference<typeof RadiusModels.contract>): string[] {
	return ref.models.value.rows.map(({ model }) => model);
}

/** Waits until `ref` lists exactly `models`. */
function lists(ref: Reference<typeof RadiusModels.contract>, models: readonly string[], ctx: Ctx<PiRoamPrincipal>) {
	return until(
		ref.models,
		(now) =>
			isDeepStrictEqual(
				now.rows.map(({ model }) => model),
				models,
			),
		within(`the models ${models.join(", ")}`, ctx),
	);
}

/** Radius's models' `refreshModels`, the owner's (Manage). */
function refreshOf(ref: Reference<typeof RadiusModels.contract>) {
	const manage = withTicks(ref, "manage");
	assert.ok(manage !== undefined, "the owner manages Radius's models");
	return manage.refreshModels;
}

/** Asserts that `call` was refused with the plugin's problem saying `key`. */
function refusedWith(call: Promise<unknown>, key: string): Promise<void> {
	return assert.rejects(call, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal((error.details as { message?: { key?: string } } | undefined)?.message?.key, key);
		return true;
	});
}

describe("the gateway's list", () => {
	it("is offered after sign-in, off Radius's own gateway, with the gateway's base URL and when it was fetched", async () => {
		w.radius.models = [gatewayModel("org-alpha"), gatewayModel("org-beta")];
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			assert.notEqual(ref.modelsRefreshedAt.value.kind, "none", "a live catalog");
			await lists(ref, ["org-alpha", "org-beta"], ctx);
			const at = await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("refreshed", ctx));
			assert.ok(at.kind === "refreshed" && at.at > 0);
			assert.deepEqual(ref.info.value.catalog, { kind: "listed" });
			const definitions = (await w.t.host.registry(ModelDefinitions, ctx)).value.get(RadiusModels.name)!.value;
			const definition = (await definitions.definition(provider(), ids.model("org-alpha"), ctx)) as {
				id: string;
				baseUrl: string;
				provider: string;
			};
			assert.deepEqual(
				{ id: definition.id, baseUrl: definition.baseUrl, provider: definition.provider },
				{ id: "org-alpha", baseUrl: w.radius.baseUrl, provider: "radius" },
			);
		});
	});

	it("offers its image and classifier models apart from the rows, each with its definition", async () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		w.radius.models = [gatewayModel("org-alpha")];
		w.radius.typed = {
			images: [{ id: "org-draw", name: "Draw", input: ["text"], output: ["image"], cost }],
			decision: [{ id: "org-judge", name: "Judge", input: ["text"], cost, contextWindow: 1000 }],
		};
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["org-alpha"], ctx);
			const definitions = (await w.t.host.registry(ModelDefinitions, ctx)).value.get(RadiusModels.name)!.value;
			assert.deepEqual(
				(await definitions.typed!(provider(), ctx)).map(({ type, model }) => ({ type, model })),
				[
					{ type: "classifier", model: "org-judge" },
					{ type: "image", model: "org-draw" },
				],
			);
			const draw = (await definitions.definition(provider(), ids.model("org-draw"), ctx)) as { type: string };
			assert.equal(draw.type, "image");
		});
	});

	it("shows a model the organization turned on and drops one it turned off at a Refresh", async (t) => {
		w.radius.models = [gatewayModel("org-alpha"), gatewayModel("org-beta")];
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["org-alpha", "org-beta"], ctx);
			const before = await until(
				ref.modelsRefreshedAt,
				({ kind }) => kind === "refreshed",
				within("refreshed", ctx),
			);
			w.radius.models = [gatewayModel("org-beta"), gatewayModel("org-gamma")];
			minuteLater(t);
			await refreshOf(ref)({}, ctx);
			assert.deepEqual(idsOf(ref), ["org-beta", "org-gamma"], "the new list at once");
			const after = ref.modelsRefreshedAt.value;
			assert.ok(after.kind === "refreshed" && before.kind === "refreshed" && after.at > before.at, "its time moved");
		});
	});

	it("keeps the list when a Refresh fails, which answers its error without the bearer", async () => {
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["radius-chat"], ctx);
			const before = await until(
				ref.modelsRefreshedAt,
				({ kind }) => kind === "refreshed",
				within("refreshed", ctx),
			);
			w.radius.configDown = true;
			const refresh = refreshOf(ref)({}, ctx);
			await refusedWith(refresh, "refreshFailed");
			await refresh.catch((error: PluginError) => {
				assert.ok(!JSON.stringify(error.details).includes("sentinel-bearer"), "the bearer redacted");
			});
			assert.deepEqual(idsOf(ref), ["radius-chat"], "kept");
			assert.deepEqual(ref.modelsRefreshedAt.value, before, "its time kept");
		});
	});
});

/** A model the gateway may list that Pi Roam can't use: its cost is incomplete. */
function withoutCost(id: string): GatewayModel {
	// Wire input a gateway may send: not a `GatewayModel` the stand-in's type knows.
	return { ...gatewayModel(id), cost: { input: 1 } } as unknown as GatewayModel;
}

describe("a model Pi Roam can't use", () => {
	for (const [what, models] of [
		["a model without its cost", [gatewayModel("org-alpha"), withoutCost("org-cheap")]],
		["an id twice", [gatewayModel("org-alpha"), gatewayModel("org-alpha")]],
	] as const) {
		it(`is left out, with ${what}: the rest saved and shown, its time moved`, async (t) => {
			w.radius.models = [gatewayModel("org-kept")];
			await w.signIn();
			await holdingListed(async (ref, ctx, fetched) => {
				w.radius.models = [...models];
				minuteLater(t);
				await refreshOf(ref)({}, ctx);
				assert.deepEqual(idsOf(ref), ["org-alpha"], "the usable models, each id once");
				const at = ref.modelsRefreshedAt.value;
				assert.ok(at.kind === "refreshed" && at.at > fetched, "its time moved");
			});
		});
	}
});

describe("a list Pi Roam can't use", () => {
	it("is a failed check when none of its models is usable: the list and its time kept, nothing saved", async () => {
		w.radius.models = [gatewayModel("org-kept")];
		await w.signIn();
		await holdingListed(async (ref, ctx, fetched) => {
			w.radius.models = [withoutCost("org-cheap"), withoutCost("org-cheaper")];
			await refusedWith(refreshOf(ref)({}, ctx), "refreshFailed");
			assert.deepEqual(idsOf(ref), ["org-kept"], "kept");
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "refreshed", at: fetched }, "its time kept");
		});
	});

	it("is not an empty list: it is saved as the organization's, with no models", async () => {
		await w.signIn();
		await holdingListed(async (ref, ctx) => {
			w.radius.models = [];
			await refreshOf(ref)({}, ctx);
			assert.deepEqual(idsOf(ref), []);
		});
	});
});

describe("a gateway that doesn't answer", () => {
	it("fails a Refresh once its deadline passed, the list kept", async (t) => {
		const armed = deadlines(t);
		await w.signIn();
		await holdingListed(async (ref, ctx, fetched) => {
			const release = w.radius.holdConfig();
			const asked = w.radius.configs();
			const refresh = refreshOf(ref)({}, ctx);
			await eventuallyAsked(asked);
			passGatewayDeadline(armed);
			await refusedWith(refresh, "refreshFailed");
			await refresh.catch((error: PluginError) => {
				assert.match(JSON.stringify(error.details), /didn't finish in 30 s/u);
			});
			release();
			assert.deepEqual(idsOf(ref), ["radius-chat"], "kept");
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "refreshed", at: fetched }, "its time kept");
		});
	});

	it("fails a background check once its deadline passed, reported", async (t) => {
		const armed = deadlines(t);
		const reported = t.mock.method(console, "error");
		const release = w.radius.holdConfig();
		const asked = w.radius.configs();
		await w.signIn();
		await w.holdingModels(async (ref) => {
			await eventuallyAsked(asked);
			passGatewayDeadline(armed);
			await eventually(
				async () => reported.mock.calls.map(({ arguments: [line] }) => String(line)),
				(lines) => lines.some((line) => line.includes("didn't finish in 30 s")),
			);
			release();
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "never" });
		});
	});
});

describe("the object's end", () => {
	it("stops a check waiting at the gateway at once, before the deadline: no drain waits for it", async (t) => {
		// The check's deadline never passes here: only the object's end can stop it.
		deadlines(t);
		const release = w.radius.holdConfig();
		const asked = w.radius.configs();
		await w.signIn();
		await w.holdingModels(async () => {
			await eventuallyAsked(asked);
		});
		await w.t.stop(context);
		release();
		assert.deepEqual(errorsOf(w.t), [], "no drain_timeout");
	});

	it("stops a Refresh waiting at the gateway at once, though its caller's end doesn't", async (t) => {
		deadlines(t);
		await w.signIn();
		let release = () => {};
		await holdingListed(async (ref, ctx) => {
			release = w.radius.holdConfig();
			const asked = w.radius.configs();
			// Its caller lets go at once: the Refresh goes on at the gateway.
			refreshOf(ref)({}, ctx).catch(() => {});
			await eventuallyAsked(asked);
		});
		await w.t.stop(context);
		release();
		assert.deepEqual(errorsOf(w.t), [], "no drain_timeout");
	});
});

/** The kinds of `server`'s background failures (a host's by its own kind: `drain_timeout`). */
function errorsOf(server: TestServer): string[] {
	return server.errors.map((error) => (error.kind === "host" ? error.error.kind : error.kind));
}

/** Lets 30 s elapse for the gateway check, even if a concurrent roster request armed a later deadline. */
function passGatewayDeadline(armed: readonly { readonly ms: number; pass(): void }[]): void {
	const elapsed = armed.filter(({ ms }) => ms === GATEWAY_MS);
	assert.ok(elapsed.length > 0, "the check armed its deadline");
	for (const deadline of elapsed) deadline.pass();
}

describe("without a usable sign-in", () => {
	it("has nothing refreshed and refuses a Refresh, until the next sign-in fetches the list", async () => {
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("refreshed", ctx));
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await until(ref.modelsRefreshedAt, ({ kind }) => kind === "none", within("nothing refreshed", ctx));
			await refusedWith(refreshOf(ref)({}, ctx), "notSignedIn");
			await signInRadius(w.t.host, ctx);
			await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("refreshed again", ctx));
		});
	});
});

describe("a restart", () => {
	it("shows the saved list at once, without asking the gateway", async () => {
		w.radius.models = [gatewayModel("org-alpha")];
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["org-alpha"], ctx);
			await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("refreshed", ctx));
		});
		const asked = w.radius.configs();
		// Offline: the gateway answers nothing it is asked.
		w.radius.configDown = true;
		next = await w.t.restart(context);
		await w.holdingModels(async (ref) => {
			assert.deepEqual(idsOf(ref), ["org-alpha"], "the saved list as the object goes live");
			assert.equal(ref.modelsRefreshedAt.value.kind, "refreshed");
		}, next);
		assert.equal(w.radius.configs(), asked, "the gateway not asked");
	});
});

describe("another sign-in", () => {
	it("never shows the previous sign-in's list", async () => {
		w.radius.models = [gatewayModel("org-old")];
		await w.signIn();
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["org-old"], ctx);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await lists(ref, [], ctx);
			w.radius.models = [gatewayModel("org-new")];
			const release = w.radius.holdConfig();
			const asked = w.radius.configs();
			await signInRadius(w.t.host, ctx);
			await until(ref.info, ({ status }) => status === "signedIn", within("signed in again", ctx));
			// The new sign-in's check waits at the gateway: its list is pi-ai's shipped one, none off Radius's gateway.
			await eventuallyAsked(asked);
			assert.deepEqual(idsOf(ref), [], "nothing of the old sign-in");
			assert.equal(ref.modelsRefreshedAt.value.kind, "never");
			release();
			await lists(ref, ["org-new"], ctx);
		});
	});

	it("aborts a refresh still waiting at the gateway: nothing of it is shown, the Refresh says so", async () => {
		w.radius.models = [gatewayModel("org-first")];
		await w.signIn();
		const first = (await w.t.host.get(RadiusAccountSignIn, {}, context)).access.value?.signIn;
		await w.holdingModels(async (ref, ctx) => {
			await lists(ref, ["org-first"], ctx);
			w.radius.models = [gatewayModel("org-stale")];
			const release = w.radius.holdConfig();
			const asked = w.radius.configs();
			const refresh = refreshOf(ref)({}, ctx);
			await eventuallyAsked(asked);
			w.radius.models = [gatewayModel("org-second")];
			await signInRadius(w.t.host, ctx);
			const login = await ctx.get(RadiusAccountSignIn, {});
			await until(
				login.access,
				(access) => access !== null && access.signIn !== first,
				within("signed in again", ctx),
			);
			await refusedWith(refresh, "signedInAgain");
			await lists(ref, ["org-second"], ctx);
			release();
			// The aborted answer, released now, changes nothing: a Refresh after it lists the gateway's list again.
			await refreshOf(ref)({}, ctx);
			assert.deepEqual(idsOf(ref), ["org-second"]);
		});
	});
});

/** Waits until the stand-in was asked for `/v1/config` more than `asked` times. */
async function eventuallyAsked(asked: number): Promise<void> {
	await eventually(
		async () => w.radius.configs(),
		(count) => count > asked,
	);
}

/** Moves the clock a minute forward for the rest of case `t`: a Refresh's time is then later than the one before. */
function minuteLater(t: TestContext): void {
	const now = Date.now.bind(Date);
	t.mock.method(Date, "now", () => now() + 60_000);
}
