// The page's side of `fileDrag` (`file-drag.ts`), in Node: a drag's offer names each file by an id of its own and the
// name the host writes, only names a host can write and at most 100, and says whether it offered any; an ask answers the file's address when it is
// made, `null` for a file of no drag or an earlier drag, or when the address can't be had; once stopped, asks answer
// `null` and an address made late goes nowhere.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { FileDrag, type FileDragMessage, type OfferedFile } from "../file-drag.ts";

/** A file named `name` whose address answers `url` (a rejection when `url` is an error). */
const file = (name: string, url: string | Error = `https://pi.example/${name}`): OfferedFile => ({
	name,
	url: () => (typeof url === "string" ? Promise.resolve(url) : Promise.reject(url)),
});

/** A file whose address is made when the test says. */
function heldFile(name: string): { readonly file: OfferedFile; readonly made: (url: string) => void } {
	let made: (url: string) => void = () => {};
	const url = new Promise<string>((resolve) => {
		made = resolve;
	});
	return { file: { name, url: () => url }, made };
}

/** Lets the promises answered so far settle. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("the files a drag carries to the host", () => {
	let sent: FileDragMessage[];
	let drag: FileDrag;

	beforeEach(() => {
		sent = [];
		drag = new FileDrag((message) => sent.push(message));
	});

	it("offers each file by an id of its own and its name; a drag of none sends nothing", () => {
		assert.equal(drag.offer([file("notes.md"), file("会議 メモ.md")]), true);
		assert.equal(drag.offer([]), false);
		assert.deepEqual(sent, [
			{
				kind: "drag",
				files: [
					{ file: "1.1", name: "notes.md" },
					{ file: "1.2", name: "会議 メモ.md" },
				],
			},
		]);
	});

	it("offers only names a host can write, and at most 100 files", () => {
		assert.equal(drag.offer([file(".."), file("a/b"), file("n".repeat(256))]), false, "none a host can write");
		drag.offer([file(".."), ...Array.from({ length: 120 }, (_, at) => file(`f${at}`))]);
		const [offer] = sent;
		assert.ok(offer?.kind === "drag");
		assert.equal(offer.files.length, 100);
		assert.deepEqual(offer.files[0], { file: "2.1", name: "f0" });
	});

	it("answers an ask with the file's address, null for a file of no drag or of an earlier one, or that fails", async () => {
		drag.offer([file("a.txt"), file("b.txt", new Error("refused"))]);
		drag.ask(1, "1.1");
		drag.ask(2, "1.2");
		drag.ask(3, "9.9");
		await settled();
		drag.offer([file("c.txt")]);
		drag.ask(4, "1.1");
		drag.ask(5, "2.1");
		await settled();
		assert.deepEqual(sent.slice(1), [
			{ kind: "download", ask: 3, url: null },
			{ kind: "download", ask: 1, url: "https://pi.example/a.txt" },
			{ kind: "download", ask: 2, url: null },
			{ kind: "drag", files: [{ file: "2.1", name: "c.txt" }] },
			{ kind: "download", ask: 4, url: null },
			{ kind: "download", ask: 5, url: "https://pi.example/c.txt" },
		]);
	});

	it("once stopped, answers null and sends no address made late", async () => {
		const held = heldFile("a.txt");
		drag.offer([held.file]);
		drag.ask(1, "1.1");
		drag.stop();
		held.made("https://pi.example/a.txt");
		drag.ask(2, "1.1");
		await settled();
		assert.deepEqual(sent.slice(1), [{ kind: "download", ask: 2, url: null }]);
	});
});
