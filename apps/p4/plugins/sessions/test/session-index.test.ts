// `SessionIndex` (`session-index.ts`, `contract.server.ts`): the sessions there are, as other plugins' server code
// reads them: one by id (none for an id of no session), every one in id order a page at a time, archived ones too.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SessionIndex } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { type SessionsServer, sessionsServer, WITH_MACHINES } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, WITH_MACHINES);
});

afterEach(() => s.close());

describe("the session index", () => {
	it("answers one session by id, and none for an id of no session", async () => {
		const session = await s.session("one");
		const index = await s.n.host.get(SessionIndex, {}, context);
		assert.deepEqual((await index.sessions.one.page({ session }, 1, context)).items, [{ session }]);
		assert.deepEqual((await index.sessions.one.page({ session: ids.session("nope") }, 1, context)).items, []);
	});

	it("lists every session in id order, a page at a time, archived ones too", async () => {
		const made = [await s.session("one"), await s.session("two"), await s.session("three")];
		await s.n.things.setArchived({ parent: s.n.pi, workspace: made[1]!, archived: true }, context);
		const index = await s.n.host.get(SessionIndex, {}, context);
		const first = await index.sessions.all.page({}, 2, context);
		const rest = await index.sessions.all.page({}, 2, context, { after: first.next });
		assert.equal(rest.next, undefined);
		assert.deepEqual(
			[...first.items, ...rest.items].map(({ session }) => session),
			[...made].sort(),
		);
	});
});
