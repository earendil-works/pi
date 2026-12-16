// A shown conversation's paths read as mentions (`path-mentions.ts`): a followed path is asked once however many
// follow it, and only once a reader is there; its followers are told its answer, how the reader labels it kept with it;
// a path naming nothing stays unfound; a new reader asks every followed path again, and an answer of the reader it
// replaced is dropped; a failed ask keeps nothing, so the next follower asks again; a path no longer followed is not asked again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/p4/v1";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import type { PathSubject } from "@earendil-works/p4/v1/web/mentions";
import { PathMentions } from "../path-mentions.ts";

const FILE = "pi.files.file" as MentionTypeName;

/** A chip labelled by the words that wrote its path. */
const AS_WRITTEN = (written: string) => written;

/** A reader whose asks wait until the test answers them: each ask's path and its answer. */
function reader() {
	const asks: {
		path: string;
		answer: (subject: JsonValue | undefined, label?: (written: string) => string) => void;
		fail: () => void;
	}[] = [];
	return {
		asks,
		read: (path: string) =>
			new Promise<PathSubject<JsonValue> | undefined>((answer, reject) =>
				asks.push({
					path,
					answer: (subject, label = AS_WRITTEN) => answer(subject === undefined ? undefined : { subject, label }),
					fail: () => reject(new Error("the link went down")),
				}),
			),
	};
}

/** Lets the answers given reach the store. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("a conversation's paths", () => {
	it("are asked once per path, once a reader is there, and their followers told", async () => {
		const paths = new PathMentions();
		let told = 0;
		paths.follow("a.ts", () => told++);
		paths.follow("a.ts", () => told++);
		const one = reader();
		paths.setReader({ type: FILE, read: one.read });
		assert.deepEqual(
			one.asks.map((ask) => ask.path),
			["a.ts"],
		);
		one.asks[0]!.answer({ path: "/w/a.ts" });
		await settled();
		assert.equal(told, 2);
		assert.deepEqual(paths.found("a.ts"), { type: FILE, subject: { path: "/w/a.ts" }, label: AS_WRITTEN });
	});

	it("keep how the reader labels what a path names", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, read: one.read });
		paths.follow("src", () => {});
		one.asks[0]!.answer({ path: "/w/src" }, (written) => `${written}/`);
		await settled();
		assert.equal(paths.found("src")?.label("src"), "src/");
	});

	it("leave a path naming nothing unfound", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, read: one.read });
		paths.follow("gone.txt", () => {});
		one.asks[0]!.answer(undefined);
		await settled();
		assert.equal(paths.found("gone.txt"), undefined);
		paths.follow("gone.txt", () => {});
		assert.equal(one.asks.length, 1, "known to name nothing: not asked again");
	});

	it("are asked again by a new reader, the replaced reader's answer dropped", async () => {
		const paths = new PathMentions();
		paths.follow("a.ts", () => {});
		const one = reader();
		const two = reader();
		paths.setReader({ type: FILE, read: one.read });
		paths.setReader({ type: FILE, read: two.read });
		one.asks[0]!.answer({ path: "/old/a.ts" });
		await settled();
		assert.equal(paths.found("a.ts"), undefined);
		two.asks[0]!.answer({ path: "/new/a.ts" });
		await settled();
		assert.deepEqual(paths.found("a.ts"), { type: FILE, subject: { path: "/new/a.ts" }, label: AS_WRITTEN });
	});

	it("keep nothing of a failed ask: the next follower asks again", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, read: one.read });
		paths.follow("a.ts", () => {});
		one.asks[0]!.fail();
		await settled();
		paths.follow("a.ts", () => {});
		assert.equal(one.asks.length, 2);
	});

	it("are not asked again by a new reader once no longer followed", () => {
		const paths = new PathMentions();
		const unfollow = paths.follow("a.ts", () => {});
		unfollow();
		const one = reader();
		paths.setReader({ type: FILE, read: one.read });
		assert.equal(one.asks.length, 0);
	});
});
