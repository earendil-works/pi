// What the view takes as a framed widget's download (`bridge-message.ts`), and the name the file gets (`download-name.ts`):
// a widget's own script can post anything on the bridge's channel, so each field is checked. Pure.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bridgeMessage } from "../bridge-message.ts";
import { downloadName } from "../download-name.ts";
import { BRIDGE_CHANNEL } from "../own.ts";

describe("a framed widget's download message", () => {
	const file = new Blob(["x"]);
	const message = { channel: BRIDGE_CHANNEL, kind: "download", id: "1", file, name: "a/b.txt" };

	it("is taken with its Blob as it is and its name cleaned", () => {
		assert.deepEqual(bridgeMessage(message), { kind: "download", id: "1", file, name: "a_b.txt" });
	});

	it("is nothing with anything but an id, a Blob and a string as its name", () => {
		for (const wrong of [
			{ file: "blob:http://127.0.0.1/1" },
			{ file: { size: 1, type: "", slice: () => file } },
			{ file: undefined },
			{ name: undefined },
			{ name: { toString: () => "a.txt" } },
			{ id: undefined },
			{ id: "" },
			{ id: "1".repeat(65) },
			{ channel: "another" },
		])
			assert.equal(bridgeMessage({ ...message, ...wrong }), undefined, JSON.stringify(wrong));
	});
});

describe("a download's name", () => {
	/** Each text and the name it gives. */
	const cases = (pairs: readonly (readonly [string, string])[]) => {
		for (const [text, name] of pairs) assert.equal(downloadName(text), name, JSON.stringify(text));
	};

	it("stays as it is when it is a plain file name, in any script", () => {
		cases([
			["1000001988-60fps.mp4", "1000001988-60fps.mp4"],
			["Übersicht (2).tar.gz", "Übersicht (2).tar.gz"],
			["売上 レポート.csv", "売上 レポート.csv"],
			["README", "README"],
		]);
	});

	it("has no path and nothing Windows refuses", () => {
		cases([
			["../../etc/passwd", "_.._etc_passwd"],
			["C:\\Users\\x.txt", "C__Users_x.txt"],
			['a*b?"<c>|.txt', "a_b___c__.txt"],
			[".bashrc", "bashrc"],
			["setup.exe. .", "setup.exe"],
		]);
	});

	it("has no control, bidi or invisible characters: its extension reads as it is", () => {
		cases([
			["photo\u202Egpj.exe", "photogpj.exe"],
			["\u2067a\u2069\u200F.txt", "a.txt"],
			["a\u200Bb\uFEFF\u0000\u007F.txt", "ab.txt"],
			[`photo.jpg${" \n\t\u00A0".repeat(60)}.exe`, "photo.jpg.exe"],
			[`photo.jpg${" \u200B\u0000".repeat(60)}x.exe`, "photo.jpg x.exe"],
			["a\uD800.txt", "a\uFFFD.txt"],
		]);
	});

	it("is never empty", () => {
		cases([
			["", "download"],
			[" . .. ", "download"],
			["\u202E\u0007", "download"],
		]);
	});

	it("is at most 200 bytes, cut before its extension and never inside a character", () => {
		const long = downloadName(`${"a".repeat(5_000)}.mp4`);
		assert.equal(long, "a".repeat(200), "past what is looked at, its end is no extension");
		assert.equal(downloadName(`${"a".repeat(300)}.mp4`), `${"a".repeat(196)}.mp4`);
		assert.equal(downloadName(`${"売".repeat(300)}.mp4`), `${"売".repeat(65)}.mp4`);
		assert.equal(downloadName(`${"😀".repeat(300)}.mp4`), `${"😀".repeat(49)}.mp4`);
		assert.equal(downloadName(`a.${"b".repeat(300)}`), `a.${"b".repeat(198)}`, "a long ending is no extension");
	});
});
