// The agent to agent plugin's server contract (`contract.server.ts`): server code sets a session's inbox as it makes
// the session, read back as its Settings shows it (set, with whether it was Private then); refused for no live session.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { setSessionInbox } from "../contract.server.ts";
import { type A2AWorld, a2aWorld } from "./a2a-world.ts";

let w: A2AWorld;

before(async () => {
	w = await a2aWorld(context);
});

after(() => w?.close());

describe("setSessionInbox", () => {
	it("sets a new session's inbox as server code, Private or not", async () => {
		const place = await w.place("Channels");
		const ceo = await w.session("#ceo", place);
		const sales = await w.session("#sales", place, { private: true });
		const set = (session: SessionId, inbox: "open" | "replies") =>
			w.s.n.host.root((ctx) => setSessionInbox(session, inbox, ctx), context);
		assert.deepEqual(await set(ceo, "replies"), { inbox: "replies", set: true, private: false });
		assert.deepEqual(await set(sales, "open"), { inbox: "open", set: true, private: true });
	});

	it("refuses a session that is no live one", async () => {
		const place = await w.place("Nowhere");
		await assert.rejects(
			w.s.n.host.root((ctx) => setSessionInbox(place as SessionId, "open", ctx), context),
			/no live session/,
		);
	});
});
