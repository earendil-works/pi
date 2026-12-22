// A shown conversation's paths drawn as mentions (`path-mentions.ts`): a path is placed from its form alone once a
// reader is there, nothing asked however many follow it; only a check (a press on its chip) asks the reader, once per
// path, and its followers are told what it found: the checked subject from then on, how the reader labels it kept with
// it; several or none are the press's answer alone (the chip stays placed, the next press asks again); a check's answer
// for a reader replaced meanwhile is dropped; a failed check keeps nothing; a new reader places every path anew.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import type { PathCheck, PathReading } from "@earendil-works/pi-roam/v1/web/mentions";
import { PathMentions, writtenPath } from "../path-mentions.ts";

const FILE = "pi.files.file" as MentionTypeName;

/** A chip labelled by the words that wrote its path. */
const AS_WRITTEN = (written: string) => written;

/** A reader placing a path at `/w/<path>`, whose checks wait until the test answers them. */
function reader() {
	const asks: {
		path: string;
		folders: readonly string[] | undefined;
		answer: (subject: JsonValue | undefined, label?: (written: string) => string) => void;
		several: (paths: readonly string[]) => void;
		fail: () => void;
	}[] = [];
	const reading: PathReading<JsonValue> = {
		place: (path) => (path.startsWith("~") ? undefined : { subject: { path: `/w/${path}` }, label: AS_WRITTEN }),
		check: (path, folders) =>
			new Promise<PathCheck<JsonValue>>((answer, reject) =>
				asks.push({
					path,
					folders,
					answer: (subject, label = AS_WRITTEN) =>
						answer(
							subject === undefined
								? { kind: "none", searched: "/w", partial: false }
								: { kind: "found", subject, label },
						),
					several: (paths) =>
						answer({
							kind: "several",
							found: paths.map((shown) => ({ subject: { path: `/w/${shown}` }, label: AS_WRITTEN, shown })),
							partial: false,
						}),
					fail: () => reject(new Error("the link went down")),
				}),
			),
	};
	return { asks, reading };
}

/** Lets the answers given reach the store. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("a conversation's paths", () => {
	it("are placed from their form once a reader is there, nothing asked", () => {
		const paths = new PathMentions();
		paths.follow(writtenPath("a.ts"), () => {});
		assert.equal(paths.shown(writtenPath("a.ts")), undefined, "no reader: no chip");
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		assert.deepEqual(paths.shown(writtenPath("a.ts")), {
			kind: "placed",
			found: { type: FILE, subject: { path: "/w/a.ts" }, label: AS_WRITTEN },
		});
		assert.equal(paths.shown(writtenPath("~anna/a.ts")), undefined, "a path the reader can't place");
		assert.equal(one.asks.length, 0, "drawing asks nothing");
	});

	it("are checked once per path, their followers told what it names, its label kept", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		let told = 0;
		paths.follow(writtenPath("src"), () => told++);
		const first = paths.check(writtenPath("src"));
		one.asks[0]!.answer({ path: "/w/src" }, (written) => `${written}/`);
		const found = await first;
		assert.equal(found.kind === "found" && found.found.label("src"), "src/");
		assert.equal(told, 1);
		const shown = paths.shown(writtenPath("src"));
		assert.equal(shown?.kind, "checked");
		assert.equal(shown?.kind === "checked" ? shown.found.label("src") : undefined, "src/");
		await paths.check(writtenPath("src"));
		assert.equal(one.asks.length, 1, "checked: not asked again");
	});

	it("are checked with the folders their answer names near them, the same words near others another chip", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		const near = writtenPath("a.png", ["/tmp/shots/"]);
		const checked = paths.check(near);
		assert.deepEqual(one.asks[0]!.folders, ["/tmp/shots/"], "the reader tries the path in them");
		one.asks[0]!.answer({ path: "/tmp/shots/a.png" });
		await checked;
		assert.equal(paths.shown(near)?.kind, "checked");
		assert.equal(paths.shown(writtenPath("a.png"))?.kind, "placed", "another answer's a.png: not checked");
		assert.equal(paths.shown(writtenPath("a.png", ["/tmp/other/"]))?.kind, "placed");
	});

	it("answer several or none for the press alone: the chip stays placed, the next press asks again", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		const none = paths.check(writtenPath("gone.txt"));
		one.asks[0]!.answer(undefined);
		assert.deepEqual(await none, { kind: "none", searched: "/w", partial: false });
		assert.equal(paths.shown(writtenPath("gone.txt"))?.kind, "placed", "no strike-through: still a chip");
		const several = paths.check(writtenPath("install.md"));
		one.asks[1]!.several(["a/install.md", "b/install.md"]);
		const answer = await several;
		assert.deepEqual(answer.kind === "several" ? answer.found.map(({ shown, type }) => ({ shown, type })) : [], [
			{ shown: "a/install.md", type: FILE },
			{ shown: "b/install.md", type: FILE },
		]);
		assert.equal(paths.shown(writtenPath("install.md"))?.kind, "placed");
		void paths.check(writtenPath("gone.txt")).catch(() => {});
		assert.equal(one.asks.length, 3, "asked again");
	});

	it("drop a check's answer for a reader replaced meanwhile, and are placed anew", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		const checked = paths.check(writtenPath("a.ts"));
		paths.setReader({ type: FILE, reading: reader().reading });
		one.asks[0]!.answer({ path: "/w/old/a.ts" });
		assert.deepEqual(await checked, { kind: "none", searched: undefined, partial: false });
		assert.equal(
			paths.shown(writtenPath("a.ts"))?.kind,
			"placed",
			"the new reader's placing, not the old one's miss",
		);
	});

	it("keep nothing of a failed check: the next check asks again", async () => {
		const paths = new PathMentions();
		const one = reader();
		paths.setReader({ type: FILE, reading: one.reading });
		const failed = paths.check(writtenPath("a.ts"));
		one.asks[0]!.fail();
		await assert.rejects(failed);
		assert.equal(paths.shown(writtenPath("a.ts"))?.kind, "placed");
		void paths.check(writtenPath("a.ts")).catch(() => {});
		await settled();
		assert.equal(one.asks.length, 2);
	});
});
