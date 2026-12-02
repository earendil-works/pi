// `HomeDefault` (`home-default-object.ts`): every person reads the install's default home view (none until an owner
// sets it) and sees it change live; only an owner's reference has `setView`; a session's agent and the server are
// refused; an id of other characters than a view id's is refused; it is kept, and still read, across a reload of the
// things plugin while held.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	HomeDefault,
	isChordError,
	type P4Principal,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { ThingsStore } from "../contract.server.ts";
import { THINGS, type World, world } from "./world.ts";

let w: World;
let owner: P4Principal;
let leo: P4Principal;

beforeEach(async () => {
	w = await world(context);
	const store = await w.host.get(ThingsStore, {}, context);
	const { person, name } = await store.machineOwner({}, context);
	owner = { kind: "person", id: person, name };
	const id = await store.createPerson({ name: "Leo", madeBy: { kind: "plugin", plugin: "test" } }, context);
	leo = { kind: "person", id, name: "Leo" };
});

afterEach(() => w.close(context));

/** `fn` with `principal`'s reference to `HomeDefault`, in a scope of theirs. */
function holding<T>(
	principal: P4Principal,
	fn: (ref: Reference<typeof HomeDefault>, ctx: Context) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(HomeDefault, {}), ctx), context, { principal });
}

/** Sets the install's default to `view` as the owner. */
function setAsOwner(view: string): Promise<null> {
	return holding(owner, (ref, ctx) => withTicks(ref, "set")!.setView({ view }, ctx));
}

describe("the install's default home view", () => {
	it("is none until an owner sets it, and every person sees it set live", async () => {
		await holding(leo, async (ref, ctx) => {
			assert.equal(ref.view.value, null);
			await setAsOwner("test.launcher");
			assert.equal(await until(ref.view, (view) => view === "test.launcher", ctx), "test.launcher");
		});
	});

	it("gives `setView` to an owner only", async () => {
		assert.equal(await holding(owner, async (ref) => withTicks(ref, "set") !== undefined), true);
		assert.equal(
			await holding(leo, async (ref) => withTicks(ref, "set") === undefined && ref.setView === undefined),
			true,
		);
	});

	it("refuses a session's agent and the server", async () => {
		const forbidden = (error: unknown) => isChordError(error) && error.code === "forbidden";
		await assert.rejects(
			w.host.root((ctx) => ctx.get(HomeDefault, {}, { readyTimeout: 500 }), context, {
				principal: { kind: "worker", session: "s1" },
			}),
			forbidden,
		);
		await assert.rejects(w.host.get(HomeDefault, {}, context, { readyTimeout: 500 }), forbidden);
	});

	it("takes a view id's characters only", async () => {
		const taken = ["things.admin", "a", "x".repeat(64), "test-home.launcher", "a_b-c.d"];
		const refused = ["Not a view", "", "a/b", "-a", ".a", "x".repeat(65), "Things.admin"];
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
			await setAsOwner("things.admin");
			assert.equal(await until(ref.view, (view) => view === "things.admin", ctx), "things.admin");
		});
		assert.deepEqual(w.errors, []);
	});
});
