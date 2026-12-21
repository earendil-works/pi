// Marking a session read (`mark-read.ts`) against a real server's `MyMarks`, as a person whose read mark is already
// further (another device read further): a lower answer is done and leaves the stored mark, a newer one is stored, any
// other refusal (a session the person isn't present in) stays a failure; a write its link took down (`unavailable`) is
// done too, `useMarkRead` writing again once the connection is back.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	ChordError,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	isChordError,
	MyMarks,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer, sessionsServer } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { markRead } from "../mark-read.ts";

let s: SessionsServer;
let session: SessionId;
let leo: Extract<PiRoamPrincipal, { kind: "person" }>;

beforeEach(async () => {
	s = await sessionsServer(context);
	const team = await s.n.things.makeWorkspace(
		{ kind: Place.name, workspace: s.n.pi, name: "Team", input: {}, by: BY },
		context,
	);
	leo = await s.n.person("Leo", team);
	session = await s.session("Release notes", {}, team);
	await s.n.things.setMark(
		{ person: leo.person, workspace: session, row: session, mark: ReadAt.name, value: 1200 },
		context,
	);
});

afterEach(() => s.close());

/** Marks `target` read up to `value` as Leo; the failure, if any. */
function mark(target: SessionId, value: EpochMs): Promise<unknown> {
	return s.n.host.root(
		async (ctx) => {
			const marks = await ctx.get(MyMarks, {}, { readyTimeout: 500 });
			// `set` as a page reads it from `held.plain`: given by no tick.
			return markRead(marks, target, value, ctx).then(
				() => undefined,
				(failure: unknown) => failure,
			);
		},
		context,
		{ principal: leo },
	);
}

/** Leo's read mark on the session, stored. */
function stored(): unknown {
	const marks = s.n.world.rows("marks").filter((row) => row.person === leo.person && row.mark === ReadAt.name);
	return marks.length === 0 ? undefined : JSON.parse(String(marks[0]!.value));
}

describe("marking a session read", () => {
	it("a lower answer is done and lowers nothing; a newer one is stored; another refusal stays a failure", async () => {
		assert.equal(await mark(session, ids.epochMs(900)), undefined, "a lower answer is done");
		assert.equal(stored(), 1200, "the stored mark stays");
		assert.equal(await mark(session, ids.epochMs(1500)), undefined);
		assert.equal(stored(), 1500, "a newer answer is stored");
		const failure = await mark(ids.session("no-such-session"), ids.epochMs(5));
		assert.ok(isChordError(failure, "forbidden"), "a refusal other than markBelow stays a failure");
	});

	it("a write its link took down is done, not a failure the view would show for good", async () => {
		const lost = { set: () => Promise.reject(new ChordError({ code: "unavailable", message: "the link closed" })) };
		await markRead(lost, session, ids.epochMs(1500), context);
	});
});
