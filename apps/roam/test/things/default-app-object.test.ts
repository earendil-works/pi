// `DefaultApp` (`default-app-object.ts`): every person reads the install's default app (none until an owner sets it)
// and sees it change live; only an owner's reference has `setApp`; a session's agent and the server are refused; an id
// of other characters than an app id's is refused; it is kept, and still read, across a reload of the things plugin
// while held. A plugin's server code offers its app as the default (`Things.offerDefaultApp`): set only while none is,
// so an owner's choice, or an earlier offer, is kept.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	DefaultApp,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { THINGS, type World, world } from "./world.ts";

let w: World;
let owner: PiRoamPrincipal;
let leo: PiRoamPrincipal;

beforeEach(async () => {
	w = await world(context);
	const store = await w.host.get(ThingsStore, {}, context);
	const { person, name } = await store.machineOwner({}, context);
	owner = { kind: "person", person: person, name };
	const id = await store.createPerson(
		{ name: "Leo", madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
		context,
	);
	leo = { kind: "person", person: id, name: "Leo" };
});

afterEach(() => w.close(context));

/** `fn` with `principal`'s reference to `DefaultApp`, in a scope of theirs. */
function holding<T>(
	principal: PiRoamPrincipal,
	fn: (ref: Reference<typeof DefaultApp>, ctx: Context) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(DefaultApp, {}), ctx), context, { principal });
}

/** Sets the install's default app to `view` as the owner. */
function setAsOwner(view: string): Promise<null> {
	return holding(owner, (ref, ctx) => withTicks(ref, "set")!.setApp({ app: ids.view(view) }, ctx));
}

describe("the install's default app", () => {
	it("is none until an owner sets it, and every person sees it set live", async () => {
		await holding(leo, async (ref, ctx) => {
			assert.equal(ref.app.value, null);
			await setAsOwner("test.launcher");
			assert.equal(await until(ref.app, (view) => view === "test.launcher", ctx), "test.launcher");
		});
	});

	it("gives `setApp` to an owner only", async () => {
		assert.equal(await holding(owner, async (ref) => withTicks(ref, "set") !== undefined), true);
		assert.equal(
			await holding(leo, async (ref) => withTicks(ref, "set") === undefined && ref.setApp === undefined),
			true,
		);
	});

	it("refuses a session's agent and the server", async () => {
		const forbidden = (error: unknown) => isChordError(error) && error.code === "forbidden";
		await assert.rejects(
			w.host.root((ctx) => ctx.get(DefaultApp, {}, { readyTimeout: 500 }), context, {
				principal: { kind: "worker", session: ids.session("s1") },
			}),
			forbidden,
		);
		await assert.rejects(w.host.get(DefaultApp, {}, context, { readyTimeout: 500 }), forbidden);
	});

	it("takes an app id's characters only", async () => {
		const taken = ["acme.board.app", "a", "x".repeat(256), "roam-test-home.launcher", "ab-c.d"];
		const refused = [
			"Not a view",
			"",
			"a~b",
			"a:b",
			"a/b",
			"a_b-c.d",
			"ab--c.d",
			"@acme/polls.app",
			"-a",
			".a",
			"x".repeat(257),
			"Things.admin",
		];
		for (const view of [...taken, ...refused]) {
			const answer = await setAsOwner(view).then(
				() => true,
				(error: unknown) => {
					if (isChordError(error)) return false;
					throw error;
				},
			);
			assert.equal(answer, taken.includes(view), view);
		}
	});

	it("keeps the default across a reload of the things plugin while held", async () => {
		await setAsOwner("test.launcher");
		await holding(leo, async (ref, ctx) => {
			await w.reload(THINGS.name, context);
			await setAsOwner("acme.board.app");
			assert.equal(await until(ref.app, (view) => view === "acme.board.app", ctx), "acme.board.app");
		});
		assert.deepEqual(w.errors, []);
	});
});

describe("the default app offered by a plugin's server code", () => {
	/** Offers `app` as the default through `Things`. */
	async function offer(app: string): Promise<null> {
		return (await w.host.get(Things, {}, context)).offerDefaultApp({ app: ids.view(app) }, context);
	}

	/** The default as Leo reads it now. */
	function current(): Promise<string | null> {
		return holding(leo, async (ref) => ref.app.value);
	}

	it("is set while none is, and every person sees it", async () => {
		await holding(leo, async (ref, ctx) => {
			await offer("test.launcher");
			assert.equal(await until(ref.app, (view) => view === "test.launcher", ctx), "test.launcher");
		});
	});

	it("keeps an earlier offer, and an owner's choice", async () => {
		await offer("test.launcher");
		await offer("test.other");
		assert.equal(await current(), "test.launcher");
		await setAsOwner("things.admin");
		await offer("test.launcher");
		assert.equal(await current(), "things.admin");
	});

	it("takes an app id's characters only", async () => {
		await assert.rejects(offer("Not an app"), (error: unknown) => isChordError(error));
		assert.equal(await current(), null);
	});
});
