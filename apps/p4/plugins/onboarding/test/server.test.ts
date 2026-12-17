// The owner's onboarding on the server (`server.ts`, `store.ts`, `Onboarding`): only owners hold it; each owner's
// progress is their own; `open` makes the track's session in Global once (also when two tabs open it at once),
// answers the same one while it is live, and makes it anew once it was archived or removed; `reach` and `finish`
// record per track; `startOver` archives the track's session in the place right above it (Pi, or the place a move put
// it in) and forgets the track, the other track and Global staying. One server for the file: every case has its own
// owners, so no case reads another's rows. A session is archived only once its make ran `made`: those steps retry
// until then (`eventually`).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	owner,
	person,
	TEST_PLACES,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { Onboarding, type TrackProgress } from "../contract.ts";

let t: TestServer;
let pi: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES] }, context);
	pi = await (await t.host.get(Things, {}, context)).pi({}, context);
});
after(() => t?.close(context));

/** An owner's onboarding as server code holds it. */
type Held = Awaited<ReturnType<typeof t.host.get<typeof Onboarding>>>;

/** `fn` run with `principal`'s onboarding. */
function as<T>(principal: P4Principal, fn: (onboarding: Held) => Promise<T>): Promise<T> {
	return t.host.root(async (ctx) => fn(await ctx.get(Onboarding, {})), context, { principal });
}

/** How many owners the file made: each case's own get a number of their own. */
let owners = 0;

/** A new owner of the test Pi. */
async function newOwner(): Promise<P4Principal> {
	const made = await person(t, { name: `Owner ${++owners}` }, context);
	if (made.kind !== "person") throw new Error("a person");
	await (await thingsStore(t.host, context)).setOwner({ person: made.person, owner: true }, context);
	return made;
}

/** `principal`'s tracks now. */
function tracksOf(principal: P4Principal): Promise<readonly TrackProgress[]> {
	return as(principal, async (onboarding) => onboarding.tracks.value);
}

/** Whether `workspace` is archived now (`undefined`: removed). */
async function archived(workspace: WorkspaceId): Promise<boolean | undefined> {
	const [state] = await (await t.host.get(Things, {}, context)).archivedOf({ workspaces: [workspace] }, context);
	return state?.archived;
}

/** Who makes the test's places: a plugin. */
const BY = { kind: "plugin", plugin: ids.plugin("test.places") } as const;

describe("the owner's onboarding", () => {
	it("admits owners and refuses anyone else", async () => {
		assert.deepEqual(await tracksOf(await owner(t, context)), []);
		const leo = await person(t, { name: "Leo", in: [pi], role: "admin" }, context);
		await assert.rejects(tracksOf(leo), (error) => isChordError(error, "forbidden"));
	});

	it("keeps each owner's progress their own", async () => {
		const [ann, kim] = [await newOwner(), await newOwner()];
		await as(ann, (onboarding) => onboarding.reach({ track: "coding", step: "tools" }, context));
		assert.deepEqual(await tracksOf(ann), [{ track: "coding", workspace: null, step: "tools", finished: false }]);
		assert.deepEqual(await tracksOf(kim), []);
	});

	it("records the step reached and the end, per track", async () => {
		const ann = await newOwner();
		await as(ann, async (onboarding) => {
			await onboarding.reach({ track: "coding", step: "project" }, context);
			await onboarding.reach({ track: "craft", step: "places" }, context);
			await onboarding.finish({ track: "craft" }, context);
			return null;
		});
		assert.deepEqual(await tracksOf(ann), [
			{ track: "coding", workspace: null, step: "project", finished: false },
			{ track: "craft", workspace: null, step: "places", finished: true },
		]);
	});

	it("makes the track's session in Global once, and answers the same one while it is live", async () => {
		const ann = await newOwner();
		const first = await as(ann, (onboarding) => onboarding.open({ track: "coding" }, context));
		const again = await as(ann, (onboarding) => onboarding.open({ track: "coding" }, context));
		assert.equal(again, first);
		const held = await t.host.get(Workspace, { workspace: first }, context);
		const info = held.info.value;
		held.release();
		assert.ok(info.present, "live");
		assert.equal(info.parent, pi, "in Global");
		assert.deepEqual(await tracksOf(ann), [{ track: "coding", workspace: first, step: "provider", finished: false }]);
	});

	it("makes one session when two tabs open the track at once", async () => {
		const ann = await newOwner();
		const [first, second] = await Promise.all([
			as(ann, (onboarding) => onboarding.open({ track: "coding" }, context)),
			as(ann, (onboarding) => onboarding.open({ track: "coding" }, context)),
		]);
		assert.equal(second, first);
		assert.deepEqual(await tracksOf(ann), [{ track: "coding", workspace: first, step: "provider", finished: false }]);
	});

	it("makes the session anew once it was archived or removed, keeping the step reached", async () => {
		const ann = await newOwner();
		const first = await as(ann, async (onboarding) => {
			await onboarding.reach({ track: "coding", step: "ask" }, context);
			return onboarding.open({ track: "coding" }, context);
		});
		const store = await thingsStore(t.host, context);
		// A session is archived once its make ran `made` (sessions' hook), which no watchable shows here.
		await eventually(() => store.setArchived({ parent: pi, workspace: first, archived: true }, context));
		const second = await as(ann, (onboarding) => onboarding.open({ track: "coding" }, context));
		assert.ok(second !== first, "made anew once archived");
		await store.removeWorkspace({ workspace: second }, context);
		const third = await as(ann, (onboarding) => onboarding.open({ track: "coding" }, context));
		assert.ok(third !== first && third !== second, "made anew once removed");
		assert.deepEqual(await tracksOf(ann), [{ track: "coding", workspace: third, step: "ask", finished: false }]);
	});

	it("starts over: archives the session where it sits, forgets the track, leaves the other track and Global", async () => {
		const ann = await newOwner();
		const store = await thingsStore(t.host, context);
		const place = await store.makeWorkspace(
			{ kind: ids.kind("pi.test-places.place"), workspace: pi, name: "Elsewhere", input: {}, by: BY },
			context,
		);
		const session = await as(ann, async (onboarding) => {
			await onboarding.reach({ track: "craft", step: "make" }, context);
			return onboarding.open({ track: "coding" }, context);
		});
		// Moved by hand into another place: archived there, the place right above it.
		await store.moveWorkspace({ parent: pi, workspace: session, to: place }, context);
		// Archived once its make ran `made` (sessions' hook), which no watchable shows here.
		await eventually(() => as(ann, (onboarding) => onboarding.startOver({ track: "coding" }, context)));
		assert.equal(await archived(session), true, "archived, not removed");
		assert.equal(await archived(place), false, "the place it sat in stays");
		assert.deepEqual(await tracksOf(ann), [{ track: "craft", workspace: null, step: "make", finished: false }]);
	});

	it("starts a track over that has no session by forgetting it", async () => {
		const ann = await newOwner();
		await as(ann, async (onboarding) => {
			await onboarding.reach({ track: "coding", step: "tools" }, context);
			return onboarding.startOver({ track: "coding" }, context);
		});
		assert.deepEqual(await tracksOf(ann), []);
	});
});
