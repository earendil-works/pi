// Who sent a message, as a reader sees it (`senders.ts`, ERNDL-1485): the reader's own by the author's id (every
// person's while the reader isn't known); another person by their name now, else the name the entry stored; a
// subagent's report by its name and outcome; another session's agent by its session's name; Durable's own `pi.user` as
// this session's agent; and when two inputs are one sender's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { InputAuthor } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type Senders, sameAuthor, senderOf } from "../senders.ts";

/** Anna reads; the page knows Leo's name now. */
const SENDERS: Senders = { reader: ids.person("anna"), nameOf: (person) => (person === "leo" ? "Leo" : undefined) };

const anna: InputAuthor = { kind: "person", person: ids.person("anna"), name: "Anna" };
const leo: InputAuthor = { kind: "person", person: ids.person("leo"), name: "Leo (then)" };
const mara: InputAuthor = { kind: "person", person: ids.person("mara"), name: "Mara" };
const report: InputAuthor = {
	kind: "subagent",
	conversation: ids.conversation("3"),
	name: "reviewer",
	outcome: "failed",
};
const coordinator: InputAuthor = { kind: "agent", session: ids.session("s2"), name: "Deploy fix" };
const sibling: InputAuthor = { kind: "conversation", conversation: ids.conversation("5"), name: "tests" };

describe("a message's sender", () => {
	it("is the reader for their own person id, and for every person while the reader isn't known", () => {
		assert.deepEqual(senderOf(anna, SENDERS), { kind: "reader" }, "Anna's own by her id");
		assert.notDeepEqual(senderOf(leo, SENDERS), { kind: "reader" }, "Leo's not Anna's");
		const unknown: Senders = { reader: undefined, nameOf: () => undefined };
		assert.deepEqual(senderOf(leo, unknown), { kind: "reader" });
	});

	it("names another person by their name now, else by the name the entry stored", () => {
		assert.deepEqual(
			senderOf(leo, SENDERS),
			{ kind: "person", name: "Leo" },
			"Leo's name now, before the stored one",
		);
		assert.deepEqual(senderOf(mara, SENDERS), { kind: "person", name: "Mara" }, "the stored name of one not known");
	});

	it("names a subagent's report by its name and outcome, another session's agent by its name, pi.user as Agent", () => {
		const three = ids.conversation("3");
		assert.deepEqual(senderOf(report, SENDERS), {
			kind: "subagent",
			name: "reviewer",
			conversation: three,
			intent: "failed",
		});
		assert.deepEqual(senderOf(coordinator, SENDERS), { kind: "agent", title: "Deploy fix" });
		assert.deepEqual(senderOf(undefined, SENDERS), { kind: "agent", title: undefined });
		assert.deepEqual(senderOf({ ...report, outcome: "stopped" }, SENDERS), {
			kind: "subagent",
			name: "reviewer",
			conversation: three,
			intent: "stopped",
		});
		assert.deepEqual(senderOf(sibling, SENDERS), {
			kind: "subagent",
			name: "tests",
			conversation: ids.conversation("5"),
			intent: "message",
		});
	});
});

describe("one sender's inputs", () => {
	it("are a person's by id, an agent's by session, a subagent's by conversation", () => {
		assert.equal(sameAuthor(leo, { ...leo, name: "Leo" }), true, "a person by id");
		assert.equal(sameAuthor(leo, mara), false);
		assert.equal(sameAuthor(coordinator, { ...coordinator, name: "renamed" }), true);
		assert.equal(sameAuthor(coordinator, { ...coordinator, session: ids.session("s3") }), false);
		assert.equal(sameAuthor(report, { ...report, outcome: "answered" }), true);
		assert.equal(sameAuthor(report, { ...report, conversation: ids.conversation("4") }), false);
		assert.equal(
			sameAuthor(sibling, { ...sibling, name: "renamed" }),
			true,
			"an agent of the session by conversation",
		);
		assert.equal(
			sameAuthor(sibling, { ...report, conversation: sibling.conversation }),
			false,
			"a report is not a message",
		);
		assert.equal(sameAuthor(undefined, undefined), true);
		assert.equal(sameAuthor(leo, undefined), false);
	});
});
