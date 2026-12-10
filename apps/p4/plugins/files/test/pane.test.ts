// The Files pane in the coding app's session frame (`files-pane.tsx`, `file-view.tsx`, `spot.ts`, `start.ts`,
// `file-link.tsx`; the world `files-world.ts`): its header toggle opens it at the session's location; on a desktop a
// folder expands in place in the tree (no step); a file opens (a push) and shows its text under the tree, the tree's
// current row; a picture shows as its image, drawn under the page's CSP; a sound plays in its element under the CSP,
// and one its element can't play says so; the crumbs go up a step; the piece is `<machine>/<path…>`, so a reload lands on the file and Back
// returns; a refused path says so; without a location it starts at This device's home, or says no machine is there; a
// read tool card's path opens the file beside the conversation; on a phone the same in the side sheet. Uploads: a file
// picked or dropped on the tree's free space lands in its folder, a name already there (a dangling link too) asked
// first; Cancel during the name's check or the upload's address lands nothing. The tree's More, a drop on a folder's
// row and Retry are `files-tree.test.ts`'s; "Upload here…" on a phone `files-rows.test.ts`'s. Screenshots go to
// `SHOTS`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { lstat, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { address, moved, settledArea } from "../../coding/test/area-world.ts";
import { at, historyMoves } from "../../things/test/test-app-page.ts";
import { drop, filesWorld, holdCall, lists, noErrors, PANE, pick, piece, showing, text } from "./files-world.ts";

/** A GIF of one white pixel: the smallest picture every browser decodes. */
const ONE_PIXEL_GIF = Uint8Array.from([
	0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff,
	0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02,
	0x02, 0x44, 0x01, 0x00, 0x3b,
]);

/** A WAV of `seconds` of silence: 8 kHz, mono, 8-bit, the smallest sound every browser plays. */
function silence(seconds: number): Buffer {
	const samples = 8000 * seconds;
	const head = Buffer.alloc(44);
	head.write("RIFF", 0);
	head.writeUInt32LE(36 + samples, 4);
	head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16);
	head.writeUInt16LE(1, 20);
	head.writeUInt16LE(1, 22);
	head.writeUInt32LE(8000, 24);
	head.writeUInt32LE(8000, 28);
	head.writeUInt16LE(1, 32);
	head.writeUInt16LE(8, 34);
	head.write("data", 36);
	head.writeUInt32LE(samples, 40);
	return Buffer.concat([head, Buffer.alloc(samples, 0x80)]);
}

describe("the Files pane on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens at the session's location, expands a folder in place, shows a file, and reload and Back land", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${PANE}']`);
			await at(page, address(w.path, ["~side", PANE]));
			await showing(w, w.dir);
			seen = await moved(page, seen, ["pushState"], "the toggle opens the pane");
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await lists(w, "app.ts");
			seen = await moved(page, seen, [], "a folder expands in place");
			await page.browser.screenshot(join(SHOTS, "files-pane-tree-desktop.png"));
			await page.browser.click(`[data-files-entry="app.ts"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "src", "app.ts"))));
			await text(w, "export const app = 1;");
			seen = await moved(page, seen, ["pushState"], "a file is a step");
			// The card's text fades in once read.
			await page.browser.wait(
				`document.querySelector("[data-files-text]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			assert.ok(
				await page.browser.evaluate<boolean>(
					`document.querySelector('[data-files-entry="app.ts"]').getAttribute("aria-current") === "page"`,
				),
				"the open file is the tree's current row",
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pane-file-desktop.png"));
			await page.open(address(w.path, piece(w, join(w.dir, "src", "app.ts"))));
			await text(w, "export const app = 1;");
			await page.open(address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			await settledArea(page);
			await page.browser.click(`[data-files-crumb=${JSON.stringify(w.dir)}]`);
			await at(page, address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await page.browser.back();
			await at(page, address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows a picture as its image, drawn under the page's CSP", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "pixel.gif"), ONE_PIXEL_GIF);
			await page.open(address(w.path, piece(w, join(w.dir, "pixel.gif"))));
			// Decoded, not only placed: a blob URL the CSP blocks leaves the image at width 0.
			await page.browser.wait(
				`(() => { const image = document.querySelector("[data-files-image]"); return image?.complete === true && image.naturalWidth === 1; })()`,
			);
			assert.equal(
				await page.browser.evaluate<string>(`document.querySelector("[data-files-image]").alt`),
				"pixel.gif",
				"the image is named by the file",
			);
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-files-text]") === null`),
				true,
				"a picture shows no text",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("plays a sound in its element under the page's CSP, and says so of one it can't play", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "quiet.wav"), silence(2));
			await writeFile(join(w.dir, "broken.mp3"), "not a sound");
			await page.open(address(w.path, piece(w, join(w.dir, "quiet.wav"))));
			// Its length read from the file: the CSP let the element load it, the route typed it.
			await page.browser.wait(
				`(() => { const sound = document.querySelector("[data-files-audio]"); return sound !== null && sound.readyState >= 1 && Math.round(sound.duration) === 2; })()`,
			);
			assert.equal(
				await page.browser.evaluate<string>(
					`document.querySelector("[data-files-audio]").getAttribute("aria-label")`,
				),
				"quiet.wav",
				"the player is named by the file",
			);
			await page.open(address(w.path, piece(w, join(w.dir, "broken.mp3"))));
			await page.browser.wait(
				`document.querySelector("[data-files-file]")?.textContent.includes("This file can't be played here.") === true`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("says why a path is refused", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			await w.page.open(address(w.path, piece(w, join(w.dir, "missing"))));
			await w.page.browser.wait(
				`document.querySelector("[data-files-failed]")?.textContent === "This file or folder is not here."`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens a read tool card's file beside the conversation", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.server.host.root(async (ctx) => {
				const answer = await ctx.get(TranscriptAnswer, { session: w.session });
				// A tool's own spelling: `@` before a path relative to the location.
				await answer.call({ tool: "read", what: "a", path: "@a.txt", result: "first line" }, ctx);
			}, context);
			await page.open(address(w.path));
			await page.browser.click("[data-transcript-activity]");
			await page.browser.click(`[data-files-link=${JSON.stringify(join(w.dir, "a.txt"))}]`);
			await at(page, address(w.path, piece(w, join(w.dir, "a.txt"))));
			await text(w, "first line");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the Files pane's start without a location", { skip: BROWSER_SKIP }, () => {
	it("is This device's home folder", async () => {
		const w = await filesWorld(DESKTOP, "nowhere");
		try {
			await w.page.open(address(w.path, ["~side", PANE]));
			// The machine's home as its host gives it: the server's `home` (a folder in the test's own root).
			await showing(w, await realpath(w.page.server.home));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("says so when the reader sees no This device", async () => {
		const w = await filesWorld(DESKTOP, "hidden");
		try {
			await w.page.open(address(w.path, ["~side", PANE]));
			await w.page.browser.wait(
				`document.querySelector("[data-files-refused]")?.textContent === "No machine is available to you here."`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("uploads in the Files pane", { skip: BROWSER_SKIP }, () => {
	it("land a picked file and a dropped one in the folder, asking before a name already there is replaced", async () => {
		const w = await filesWorld(DESKTOP);
		const source = await realpath(await mkdtemp(join(tmpdir(), "p4-files-pick-")));
		try {
			const { page } = w;
			await writeFile(join(source, "picked.txt"), "picked bytes");
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await pick(w, [join(source, "picked.txt")]);
			await lists(w, "picked.txt");
			assert.equal(await readFile(join(w.dir, "picked.txt"), "utf8"), "picked bytes", "a picked file lands");
			await drop(w, "a.txt", "dropped bytes");
			await page.browser.click(`[data-files-upload-row="a.txt"] [data-files-replace]`);
			await page.browser.wait(`document.querySelector("[data-files-upload-row]") === null`);
			assert.equal(
				await readFile(join(w.dir, "a.txt"), "utf8"),
				"dropped bytes",
				"a dropped file replaces after asking",
			);
			noErrors(w);
		} finally {
			await w.close();
			await rm(source, { recursive: true, force: true });
		}
	});

	it("land nothing when the question is cancelled", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await drop(w, "a.txt", "dropped bytes");
			await page.browser.click(`[data-files-upload-row="a.txt"] [data-files-cancel]`);
			await page.browser.wait(`document.querySelector("[data-files-upload-row]") === null`);
			assert.equal(
				await readFile(join(w.dir, "a.txt"), "utf8"),
				"first line",
				"a cancelled question replaces nothing",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	for (const step of ["check", "upload"] as const)
		it(`land nothing when cancelled during the ${step === "check" ? "name's check" : "upload's address"}`, async () => {
			const w = await filesWorld(DESKTOP);
			try {
				const { page } = w;
				await page.open(address(w.path, piece(w, w.dir)));
				await showing(w, w.dir);
				// The page's calls naming the file: the check first, then the upload's address.
				await holdCall(w, "late.txt", step === "check" ? 1 : 2);
				await drop(w, "late.txt", "late bytes");
				await page.browser.wait("window.heldCall !== undefined");
				await page.browser.click(`[data-files-upload-row="late.txt"] [data-files-cancel]`);
				await page.browser.wait(`document.querySelector("[data-files-upload-row]") === null`);
				await page.browser.evaluate("window.heldCall()");
				// A later upload lands after whatever the cancelled one would have sent.
				await drop(w, "after.txt", "after bytes");
				await lists(w, "after.txt");
				assert.deepEqual(
					(await readdir(w.dir)).filter((name) => name !== "a.txt" && name !== "src"),
					["after.txt"],
					"a cancelled upload lands nothing",
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	it("asks before replacing a dangling link of the name", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await symlink(join(w.dir, "nowhere"), join(w.dir, "ghost.txt"));
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await drop(w, "ghost.txt", "ghost bytes");
			await page.browser.wait(
				`document.querySelector('[data-files-upload-row="ghost.txt"]')?.dataset.filesUploadState === "asking"`,
			);
			await page.browser.click(`[data-files-upload-row="ghost.txt"] [data-files-cancel]`);
			assert.equal(
				(await lstat(join(w.dir, "ghost.txt"))).isSymbolicLink(),
				true,
				"a link at the name is asked about",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the Files pane on a phone", { skip: BROWSER_SKIP }, () => {
	it("opens in the side sheet at the session's location and shows a file", async () => {
		const w = await filesWorld(PHONE);
		try {
			const { page } = w;
			await page.open(address(w.path));
			await page.browser.click(`[data-coding-side-toggle='${PANE}']`);
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="a.txt"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "a.txt"))));
			await text(w, "first line");
			// The card's text fades in once read.
			await page.browser.wait(
				`document.querySelector("[data-files-text]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pane-file-phone.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
