// A session's inbox for its Settings (`inbox-object.ts`, `SessionInbox`) on a real World: whoever is present at the
// session reads it (its default named, Private's too), live as it is set and as the session turns Private; a person at
// Editor there sets it and one at Participant doesn't (no `setInbox`); a session's own agents read it and its Admin
// agents set it; a place's id, an unknown one and a session the caller isn't in are denied alike (no existence
// oracle), anyone not present too, and a role taken away
// takes Edit at once. One server for the file: each case's places and sessions are its own.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { type A2AWorld, a2aWorld } from "./a2a-world.ts";

let w: A2AWorld;

before(async () => {
	w = await a2aWorld(context);
});

after(() => w?.close());

describe("a session's inbox for its Settings", () => {
	it("is read by whoever is present, live as it is set and as the session turns Private", async () => {
		const place = await w.place("Live");
		const session = await w.session("Session", place);
		const ann = await w.s.n.person("Ann", place);
		await w.inbox(ann, session, async (inbox, ctx) => {
			assert.deepEqual(inbox.inbox.value, { inbox: "open", set: false, private: false });
			await inbox.setInbox!({ inbox: "replies" }, ctx);
			await until(inbox.inbox, (now) => now.inbox === "replies" && now.set, within("set", ctx));
			await inbox.setInbox!({ inbox: "open" }, ctx);
			await until(inbox.inbox, (now) => now.inbox === "open", within("open again", ctx));
			// Ann made nothing here: Private takes her out, so its own agents read on.
		});
		await w.s.n.things.setPrivate({ workspace: session, private: true }, context);
		await w.inbox({ kind: "worker", session }, session, async (inbox) => {
			assert.deepEqual(
				inbox.inbox.value,
				{ inbox: "replies", set: false, private: true },
				"the set one was shared's",
			);
		});
	});

	it("is set by a person at Editor of the session, read only at Participant", async () => {
		const place = await w.place("People");
		const session = await w.session("Session", place);
		const leo = await w.s.n.person("Leo", place);
		await w.s.n.things.setRole(
			{ workspace: place, party: { kind: "person", person: leo.person }, role: "participant", source: BY, by: BY },
			context,
		);
		await w.inbox(leo, session, async (inbox) => {
			assert.equal(inbox.setInbox, undefined, "no Edit at Participant");
			assert.equal(inbox.inbox.value.inbox, "open");
		});
	});

	it("is read by a session's own agents and set by agents at Admin there", async () => {
		const place = await w.place("Agents");
		const session = await w.session("Session", place);
		const setter = await w.session("Setter", place);
		await w.inbox({ kind: "worker", session }, session, async (inbox) => {
			assert.equal(inbox.setInbox, undefined, "its own agents (Editor) don't set it");
		});
		await w.role(place, setter, "admin");
		await w.inbox({ kind: "worker", session: setter }, session, async (inbox, ctx) => {
			assert.equal((await inbox.setInbox!({ inbox: "replies" }, ctx)).inbox, "replies");
		});
	});

	it("denies a place's id (even to its Admin), an unknown id and a session they aren't in alike: no oracle", async () => {
		const place = await w.place("No session");
		const other = await w.session("Elsewhere", await w.place("Other"));
		const ivy = await w.s.n.person("Ivy", place);
		await w.s.n.things.setRole(
			{ workspace: place, party: { kind: "person", person: ivy.person }, role: "admin", source: BY, by: BY },
			context,
		);
		const denial = async (session: SessionId) => {
			let message = "";
			await assert.rejects(
				w.inbox(ivy, session, async () => {}),
				(error: Error) => {
					message = error.message;
					return true;
				},
			);
			return message;
		};
		const words = await denial(place as SessionId);
		assert.match(words, /no session of yours there/);
		assert.equal(await denial(ids.session("nowhere")), words, "an unknown id");
		assert.equal(await denial(other), words, "a session they aren't in");
	});

	it("denies anyone not present, and takes Edit away with the role", async () => {
		const place = await w.place("Away");
		const session = await w.session("Session", place);
		const other = await w.place("Elsewhere");
		const kim = await w.s.n.person("Kim", other);
		await refused(w.inbox(kim, session, async () => {}));
		const eve = await w.s.n.person("Eve", place);
		await w.inbox(eve, session, async (inbox, ctx) => {
			assert.notEqual(inbox.setInbox, undefined);
			await w.s.n.things.setRole(
				{ workspace: place, party: { kind: "person", person: eve.person }, role: "viewer", source: BY, by: BY },
				context,
			);
			await until(inbox.state, () => inbox.setInbox === undefined, within("Edit gone", ctx));
		});
	});
});
