// The Files pane and the File pane in the coding app's session frame (`files-pane.tsx`, `file-pane.tsx`,
// `file-view.tsx`, the viewers, `spot.ts`; the world `files-world.ts`), what only a browser has: a pick from the "+"
// after Chat's tab opens the Files pane beside it at the session's location (the "+" offers no File pane); on a desktop
// a folder expands in place in the tree (no step); a file opens in the File pane (a push) as the pending tab (its title
// in italics), in a group of its own beside the chat's, the Files pane staying in sight, the file the tree's current
// row; the next file takes the pending tab's place in place (a replace), Back landing on the Files pane; a double-click
// on the tab keeps it, and the next file opens as a pending tab beside it, the kept file's flat view colored; the File
// pane's foot stays in one place from file to file, also while one loads, and as the viewers switch; a text's lines
// numbered in a gutter that stays, the pane's body scrolling it both ways; a folder an answer names (written without
// its slash) gains the slash on a press and opens the Files pane there; a picture shows as its image, drawn under the page's
// CSP; a sound plays in its element under the CSP, and one its element can't play says so; a PDF shows in the browser's
// viewer under the CSP, and says it can't where the browser has none; an HTML file shows as its page, its styles drawn
// and its script not run, its source a tab; the crumbs go up a step; the pieces are `<machine>/<path…>`, so a reload
// lands on the file and Back returns (a file opened from the tree is that open alone, also while another file is shown
// and when a link's lookup answers late); a press on a tree row that opens nothing (a folder folded) is that row's act
// alone, neither the focus nor the history moving; a file an answer names is its chip, which opens the file beside the
// conversation (on a phone as a view of its own), Back returning; on a phone the file is a view of its own. Uploads: a file picked
// or dropped on the tree's free space lands in its folder, a name already there (a dangling link too) asked first;
// Cancel during the name's check or the upload's address lands nothing. A file's row and a folder's dragged onto the
// composer's field go in as their chips, the drop zone saying "Drop to mention", and so does an answer's file chip, its
// path the text for other targets; in an app that takes files (the host bridge's `fileDrag`), a dragged file's row
// offers the file and answers its single-use address, a folder's none, and the drag the app carries over the page and
// drops on the field goes in as its chip. In component tests (`pane.component.test.tsx`, ERNDL-1768): a spot naming a
// file shows its folder, a folder in the File pane opens in the Files pane, a refused path says so, and without a
// location the pane starts at This device's home or says no machine is there; the tree's More too. A drop on a folder's
// row and Retry are `files-tree.test.ts`'s; "Upload here…" on a phone `files-rows.test.ts`'s. Screenshots go to
// `SHOTS`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { lstat, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { address, moved, settledArea } from "../../../test/coding-area.ts";
import {
	addView,
	at,
	gatedFrames,
	gateFrames,
	historyMoves,
	PAINTED,
	press,
	recordFrames,
	releaseFrames,
} from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { openStep, showSteps } from "../../../test/steps-page.ts";
import {
	drop,
	FILE,
	type FilesWorld,
	filesWorld,
	holdCall,
	lists,
	movedPiece,
	noErrors,
	PANE,
	pick,
	piece,
	showing,
	text,
} from "./files-world.ts";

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

/** A PDF of one empty page: the smallest every PDF viewer opens. */
const ONE_PAGE_PDF = [
	"%PDF-1.1",
	"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
	"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
	"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj",
	"trailer<</Root 1 0 R>>",
	"%%EOF",
].join("\n");

/** A page with a style of its own and a script, which its frame must not run. */
const PAGE = `<!doctype html><title>page</title><style>body { background: rgb(250, 240, 200) }</style><p>Hello</p><script>document.title = "ran"</script>`;

/**
 * The address of the frame of page `name` as the browser loaded it: a frame of the page's (its frame tree), or one in
 * a process of its own (a target: Chrome isolates sandboxed frames), whose document the page's DevTools can't read.
 */
async function framedPage(w: FilesWorld, name: string): Promise<string | undefined> {
	const shows = (url: string) => URL.canParse(url) && new URL(url).pathname.endsWith(`/${name}`);
	const { frameTree } = (await w.page.browser.call("Page.getFrameTree")) as { readonly frameTree: FrameTree };
	const child = (frameTree.childFrames ?? []).find((each) => shows(each.frame.url));
	if (child !== undefined) return child.frame.url;
	const { targetInfos } = (await w.page.browser.call("Target.getTargets")) as {
		readonly targetInfos: readonly { readonly type: string; readonly url: string }[];
	};
	return targetInfos.find((target) => target.type === "iframe" && shows(target.url))?.url;
}

/** The second file an answer names: its name as written (in the address, percent-encoded). */
const MEMO = "会議メモ.md";

/** An answer naming two files by their paths, `notes.md` and `MEMO`, one per list item, each made here. */
async function named(w: FilesWorld): Promise<void> {
	await writeFile(join(w.dir, "notes.md"), "# Notes");
	await writeFile(join(w.dir, MEMO), "memo line");
	await w.page.server.host.root(async (ctx) => {
		const answer = await ctx.get(TranscriptAnswer, { session: w.session });
		const text = `Done:\n\n- \`${join(w.dir, "notes.md")}\`\n- \`${join(w.dir, MEMO)}\`\n`;
		await answer.answer({ text }, ctx);
	}, context);
}

/** The answer's file chips once both show: each chip's said text (`@` and the path). */
async function chips(w: FilesWorld): Promise<string[]> {
	await w.page.browser.wait(
		`document.querySelectorAll('[data-transcript-markdown] [data-mention-open="pi.files.file"]').length === 2`,
	);
	return w.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll('[data-transcript-markdown] [data-mention-open] [data-file-chip="said"]')].map((each) => each.textContent)`,
	);
}

/** The second file's chip, `MEMO`. */
const SECOND_CHIP = `[data-transcript-markdown] li:nth-child(2) [data-mention-open="pi.files.file"]`;

/** The said text of the file chip `chip` selects: its `@<label>`. */
const said = (chip: string) => `${chip} [data-file-chip="said"]`;

/**
 * An app's stand-in that takes files a drag carries (the host bridge's `fileDrag`): its channel records the page's
 * messages in `__sent` and answers each `hello` with one naming the capability.
 */
const APP_TAKING_FILES = `(() => {
	if (window !== top) return;
	window.__sent = [];
	let sequence = 0;
	const values = { insets: { top: 0, right: 0, bottom: 0, left: 0 }, titlebarArea: { x: 0, y: 0, width: 0, height: 0 }, regions: [] };
	const record = (message) => {
		window.__sent.push(JSON.parse(JSON.stringify(message)));
		if (message.kind !== "hello" || message.version !== 1) return;
		const detail = { kind: "hello", version: 1, sequence: ++sequence, values, capabilities: ["fileDrag"] };
		setTimeout(() => dispatchEvent(new CustomEvent("pi-host", { detail })), 0);
	};
	window.webkit = { messageHandlers: { piHost: { postMessage: record } } };
})()`;

/** Shows the file by viewer `viewer`, from its viewers' menu at the File pane's foot. */
async function showAs(w: FilesWorld, viewer: string): Promise<void> {
	await w.page.browser.click("[data-files-foot] [data-files-viewers]");
	await w.page.browser.click(`[data-files-viewer-menu] [data-files-viewer="${viewer}"]`);
}

/** Waits until the File pane shows a Markdown file rendered, holding `words`. */
const rendered = (w: FilesWorld, words: string) =>
	w.page.browser.wait(
		`document.querySelector("[data-files-pane-file] [data-files-markdown]")?.textContent.includes(${JSON.stringify(words)}) === true`,
	);

/** Double-clicks what `selector` finds, at its middle, with the mouse's real input (two presses, the second a double). */
async function doubleClick(w: FilesWorld, selector: string): Promise<void> {
	const { x, y } = await w.page.browser.evaluate<{ x: number; y: number }>(
		`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
	);
	for (const clickCount of [1, 2])
		for (const type of ["mousePressed", "mouseReleased"])
			await w.page.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
}

/** The selector of file `path`'s tab in the File pane (its pane id: the part, then its piece's segments encoded). */
function tab(w: FilesWorld, path: string): string {
	const segments = [w.device, ...path.split("/").filter(Boolean)].map(encodeURIComponent);
	return `[data-pane-tab="side:${FILE}/${segments.join("/")}"]`;
}

/** DevTools' frame tree, as far as `framedPage` reads it. */
type FrameTree = {
	readonly frame: { readonly url: string };
	readonly childFrames?: readonly FrameTree[];
};

describe("the Files pane on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens at the session's location, expands a folder in place, opens a file as the pending tab beside the chat, the next in its place, and reload and Back land", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			let seen = (await historyMoves(page)).length;
			await press({ page }, "[data-coding-add]");
			await page.browser.wait(`document.querySelector("[data-coding-add-item='${PANE}']") !== null`);
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-coding-add-item='${FILE}']") === null`),
				true,
				"the File pane isn't offered",
			);
			await press({ page }, `[data-coding-add-item='${PANE}']`);
			await at(page, address(w.path, ["~side", PANE]));
			await showing(w, w.dir);
			seen = await moved(page, seen, ["pushState"], "the pick opens the pane");
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await lists(w, "app.ts");
			seen = await moved(page, seen, [], "a folder expands in place");
			await page.browser.screenshot(join(SHOTS, "files-pane-tree-desktop.png"));
			await page.browser.click(`[data-files-entry="app.ts"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "src", "app.ts"), FILE)));
			await text(w, "export const app = 1;");
			seen = await moved(page, seen, ["pushState"], "a file is a step");
			assert.equal(
				await page.browser.evaluate<string>(
					`getComputedStyle(document.querySelector(${JSON.stringify(`${tab(w, join(w.dir, "src", "app.ts"))} [data-pane-title]`)})).fontStyle`,
				),
				"italic",
				"the pending tab's title in italics",
			);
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
			assert.equal(
				await page.browser.evaluate<number>(`document.querySelectorAll("[data-pane-group]").length`),
				3,
				"the file in a pane of its own, beside the chat's",
			);
			assert.ok(
				await page.browser.evaluate<boolean>(
					`document.querySelector("[data-files-path]").checkVisibility() && document.querySelector("[data-files-file]").closest("[data-pane-group]") !== document.querySelector("[data-files-path]").closest("[data-pane-group]")`,
				),
				"the tree stays in sight",
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pane-file-desktop.png"));
			await page.browser.click(`[data-files-entry="a.txt"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "a.txt"), FILE)));
			await text(w, "first line");
			seen = await moved(page, seen, ["replaceState"], "the next file in the pending tab's place, in place");
			assert.ok(
				await page.browser.evaluate<boolean>(
					`document.querySelectorAll("[data-pane-group]").length === 3 && document.querySelector(${JSON.stringify(tab(w, join(w.dir, "src", "app.ts")))}) === null && document.querySelector(${JSON.stringify(`${tab(w, join(w.dir, "a.txt"))}[data-pane-pending]`)}) !== null`,
				),
				"the next file in the pending tab's place",
			);
			await page.browser.reload();
			await text(w, "first line");
			await page.browser.back();
			await at(page, address(w.path, ["~side", PANE]));
			await page.open(address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			await settledArea(page);
			await page.browser.click(`[data-files-crumb=${JSON.stringify(w.dir)}]`);
			await at(page, address(w.path, movedPiece(w, w.dir)));
			await showing(w, w.dir);
			await page.browser.back();
			await at(page, address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps a pending tab by a double-click, the next file a pending tab beside it, both drawn flat and colored", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, ["~side", PANE]));
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await lists(w, "app.ts");
			await page.browser.click(`[data-files-entry="app.ts"]`);
			const first = tab(w, join(w.dir, "src", "app.ts"));
			await page.browser.wait(`document.querySelector(${JSON.stringify(`${first}[data-pane-pending]`)}) !== null`);
			await page.browser.wait(
				`document.querySelector('[data-files-pane-file] [data-files-text] [data-code-look="colored"]') !== null`,
			);
			await doubleClick(w, `${first} [data-pane-title]`);
			await page.browser.wait(`document.querySelector(${JSON.stringify(`${first}[data-pane-pending]`)}) === null`);
			await page.browser.click(`[data-files-entry="a.txt"]`);
			const second = tab(w, join(w.dir, "a.txt"));
			await page.browser.wait(`document.querySelector(${JSON.stringify(`${second}[data-pane-pending]`)}) !== null`);
			assert.ok(
				await page.browser.evaluate<boolean>(
					`document.querySelector(${JSON.stringify(first)}).closest("[data-pane-group]") === document.querySelector(${JSON.stringify(second)}).closest("[data-pane-group]")`,
				),
				"the kept file and the pending one in one group",
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pending-desktop.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("opens a folder an answer names, written without its slash, in the Files pane at the folder", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			const folder = join(w.dir, "src");
			await w.page.server.host.root(async (ctx) => {
				const answer = await ctx.get(TranscriptAnswer, { session: w.session });
				await answer.answer({ text: `It is in \`${folder}\`.` }, ctx);
			}, context);
			await page.open(address(w.path));
			const chip = `[data-transcript-markdown] [data-mention-open="pi.files.file"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(said(chip))}) !== null`);
			await settledArea(page);
			assert.equal(await page.browser.text(said(chip)), `@${folder}`, "as written until pressed");
			await page.browser.click(chip);
			await at(page, address(w.path, piece(w, folder)));
			await showing(w, folder);
			await lists(w, "app.ts");
			assert.equal(await page.browser.text(said(chip)), `@${folder}/`, "the machine found a folder");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("folds a folder by a press in its tree while a file is shown, moving neither the focus nor the history", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			await addView(page, PANE);
			await at(page, address(w.path, ["~side", PANE]));
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await lists(w, "app.ts");
			await page.browser.click(`[data-files-entry="app.ts"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "src", "app.ts"), FILE)));
			await text(w, "export const app = 1;");
			const seen = (await historyMoves(page)).length;
			// A tree row is a control: folding the folder is that press's act alone, the file staying focused.
			await page.browser.click(`[data-files-entry="src"]`);
			await page.browser.wait(`document.querySelector('[data-files-entry="app.ts"]') === null`);
			await moved(page, seen, [], "a press on a row that opens nothing moves no history");
			await at(page, address(w.path, piece(w, join(w.dir, "src", "app.ts"), FILE)));
			await text(w, "export const app = 1;");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1770 review round 1: a linked file opens once its lookup answers, after the click; the press's focus
	// replace came first, so Back from it skipped the file shown before.
	it("opens a linked file from the tree as that open alone, also when its lookup answers late", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await symlink("a.txt", join(w.dir, "alias.txt"));
			await page.open(address(w.path));
			await addView(page, PANE);
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await lists(w, "app.ts");
			await page.browser.click(`[data-files-entry="app.ts"]`);
			const shown = address(w.path, piece(w, join(w.dir, "src", "app.ts"), FILE));
			await at(page, shown);
			await text(w, "export const app = 1;");
			const seen = (await historyMoves(page)).length;
			await holdCall(w, "alias.txt", 1);
			await page.browser.click(`[data-files-entry="alias.txt"]`);
			await page.browser.wait("window.heldCall !== undefined");
			await page.browser.evaluate("window.heldCall()");
			await text(w, "first line");
			await moved(page, seen, ["replaceState"], "the linked file's open alone, in the pending tab's place");
			await page.browser.back();
			await at(page, address(w.path, ["~side", PANE]));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Page audit: each link's lookup acted when it answered, so a tap on A then B, B answering first, opened B and then A.
	it("opens only the latest tapped link when an earlier one's lookup answers last", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await symlink("a.txt", join(w.dir, "alias.txt"));
			await symlink(join("src", "app.ts"), join(w.dir, "other.txt"));
			await page.open(address(w.path));
			await addView(page, PANE);
			await showing(w, w.dir);
			await settledArea(page);
			await holdCall(w, "alias.txt", 1);
			await page.browser.click(`[data-files-entry="alias.txt"]`);
			await page.browser.wait("window.heldCall !== undefined");
			await page.browser.click(`[data-files-entry="other.txt"]`);
			const shown = address(w.path, piece(w, join(w.dir, "src", "app.ts"), FILE));
			await at(page, shown);
			await text(w, "export const app = 1;");
			const seen = (await historyMoves(page)).length;
			// The first link's lookup answers now: it opens nothing.
			await page.browser.evaluate("window.heldCall()");
			await new Promise((turn) => setTimeout(turn, 500));
			await at(page, shown);
			assert.equal((await historyMoves(page)).length, seen);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("renders a Markdown file, its source a tab, the foot staying where it is as the person switches", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			const lines = Array.from({ length: 80 }, (_, at) => `Line ${at} of the notes.`).join("\n\n");
			await writeFile(join(w.dir, "long.md"), `# Long\n\n${lines}`);
			await page.open(address(w.path, piece(w, join(w.dir, "long.md"), FILE)));
			await rendered(w, "Line 79");
			await page.browser.settled("[data-files-foot]");
			// Every frame's top of the foot, from before the switch until the source shows.
			await page.browser.evaluate(`(() => {
				window.footTops = [];
				const sample = () => {
					const foot = document.querySelector("[data-files-foot]");
					if (foot !== null) window.footTops.push(Math.round(foot.getBoundingClientRect().top));
					if (!window.footDone) requestAnimationFrame(sample);
				};
				requestAnimationFrame(sample);
			})()`);
			await showAs(w, "pi.files.text");
			await text(w, "Line 79");
			await page.browser.evaluate("window.footDone = true");
			const tops = await page.browser.evaluate<number[]>("window.footTops");
			assert.equal(new Set(tops).size, 1, `the foot in one place on every frame: ${tops.join(", ")}`);
			await showAs(w, "pi.files.markdown");
			await page.browser.wait(
				`document.querySelector('[data-files-shown="pi.files.markdown"][data-files-status="shown"]') !== null`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps the File pane's foot in one place and one height from file to file, while each loads too", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "short.bat"), "@echo off\r\nnode test.js %*\r\n");
			await writeFile(join(w.dir, "long.ps1"), 'param()\nWrite-Host "hi"\n'.repeat(80));
			await writeFile(join(w.dir, "notes.md"), "# Notes\n\nwith a viewers' menu\n");
			await page.open(address(w.path, ["~side", PANE]));
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="short.bat"]`);
			await text(w, "node test.js");
			await page.browser.settled("[data-files-foot]");
			// Every frame's top of the foot, from the first file through the next one's load to it shown.
			await page.browser.evaluate(`(() => {
				window.footTops = [];
				const sample = () => {
					const foot = document.querySelector("[data-files-foot]");
					const box = foot?.getBoundingClientRect();
					window.footTops.push(box === undefined ? "none" : Math.round(box.top) + "/" + Math.round(box.height));
					if (!window.footDone) requestAnimationFrame(sample);
				};
				requestAnimationFrame(sample);
			})()`);
			await page.browser.click(`[data-files-entry="long.ps1"]`);
			await text(w, "Write-Host");
			await page.browser.click(`[data-files-entry="notes.md"]`);
			await rendered(w, "viewers' menu");
			await page.browser.click(`[data-files-entry="short.bat"]`);
			await text(w, "node test.js");
			await page.browser.evaluate("window.footDone = true");
			const tops = await page.browser.evaluate<(number | string)[]>("window.footTops");
			assert.equal(
				new Set(tops).size,
				1,
				`the foot's top and height on every frame: ${[...new Set(tops)].join(", ")}`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("numbers a text's lines in a gutter that stays, the pane's body scrolling the text both ways", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			const wide = `const wide = "${"x".repeat(400)}";`;
			await writeFile(join(w.dir, "wide.ts"), `${wide}\n${"const a = 1;\n".repeat(60)}`);
			await page.open(address(w.path, piece(w, join(w.dir, "wide.ts"), FILE)));
			await text(w, "const wide");
			await page.browser.settled("[data-files-foot]");
			await page.browser.screenshot(join(SHOTS, "files-text-numbered.png"));
			const body = "[data-files-pane-file] [data-files-shown]";
			const left = (selector: string) =>
				page.browser.evaluate<number>(
					`Math.round(document.querySelector(${JSON.stringify(`${body} ${selector}`)}).getBoundingClientRect().left)`,
				);
			assert.deepEqual(
				await page.browser.evaluate<boolean[]>(`(() => {
					const body = document.querySelector(${JSON.stringify(body)});
					const text = body.querySelector("[data-files-text]");
					const gutter = body.querySelector("[data-files-gutter]").getBoundingClientRect();
					return [
						body.scrollWidth > body.clientWidth,
						text.scrollWidth <= text.clientWidth,
						Math.abs(gutter.height - text.getBoundingClientRect().height) < 1,
					];
				})()`),
				[true, true, true],
				"the body scrolls sideways, not the text inside it; the numbers as tall as the text",
			);
			const gutter = await left("[data-files-gutter]");
			const before = await left("[data-files-text]");
			await page.browser.evaluate(`document.querySelector(${JSON.stringify(body)}).scrollLeft = 300`);
			await page.browser.screenshot(join(SHOTS, "files-text-scrolled.png"));
			assert.ok((await left("[data-files-text]")) < before, "the text scrolled");
			assert.equal(await left("[data-files-gutter]"), gutter, "the numbers stayed");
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
			await page.open(address(w.path, piece(w, join(w.dir, "pixel.gif"), FILE)));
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
				await page.browser.evaluate<boolean>(
					`document.querySelector("[data-files-text]") === null && document.querySelector("[data-files-viewers]") === null`,
				),
				true,
				"a picture shows no text, and no tabs",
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
			await page.open(address(w.path, piece(w, join(w.dir, "quiet.wav"), FILE)));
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
			await page.open(address(w.path, piece(w, join(w.dir, "broken.mp3"), FILE)));
			await page.browser.wait(
				`document.querySelector("[data-files-file]")?.textContent.includes("This file can't be played here.") === true`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows a PDF in the browser's own viewer under the page's CSP", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "doc.pdf"), ONE_PAGE_PDF);
			await page.open(address(w.path, piece(w, join(w.dir, "doc.pdf"), FILE)));
			// A frame the CSP blocks holds an error page of another origin: no document of the page's to read.
			await page.browser.wait(
				`document.querySelector("[data-files-pdf]")?.contentDocument?.contentType === "application/pdf"`,
			);
			await page.browser.wait(
				`document.querySelector("[data-files-pdf]").checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pdf-desktop.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows an HTML file as its static page, sandboxed, and its source as text", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "page.html"), PAGE);
			await page.open(address(w.path, piece(w, join(w.dir, "page.html"), FILE)));
			await page.browser.wait(
				`document.querySelector("[data-files-page]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			assert.equal(
				await page.browser.evaluate<string>(`document.querySelector("[data-files-page]").getAttribute("sandbox")`),
				"",
				"the frame runs nothing",
			);
			// What it draws under its own CSP is the page route's (`server.test.ts`): its styles, never its scripts.
			assert.match(
				(await framedPage(w, "page.html")) ?? "",
				/\/x\/pi\.files\/page\//,
				"the page route, not blocked",
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-page-desktop.png"));
			await showAs(w, "pi.files.text");
			await text(w, "<p>Hello</p>");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	for (const [source, selector] of [
		["tree's link", '[data-files-entry="alias.txt"]'],
		["command's link", '[data-tools-path="src/app.ts"]'],
		["answer's chip", '[data-transcript-markdown] [data-mention-open="pi.files.file"]'],
	] as const)
		it(`Back to Chat during the ${source} lookup leaves the file closed`, async () => {
			const w = await filesWorld(DESKTOP);
			try {
				const { page } = w;
				const { browser } = page;
				const file = join(w.dir, "src", "app.ts");
				await recordFrames(page);
				if (source === "tree's link") {
					await symlink(file, join(w.dir, "alias.txt"));
					await page.open(address(w.path));
					await addView(page, PANE);
					await showing(w, w.dir);
					await gateFrames(page, "alias.txt");
				} else {
					await page.server.host.root(async (ctx) => {
						const writer = await ctx.get(TranscriptAnswer, { session: w.session });
						await writer.call({ tool: "bash", what: "tsc", result: "src/app.ts:1:3 - error" }, ctx);
						await writer.answer({ text: `See \`${file}\`.` }, ctx);
					}, context);
					await page.open(address(w.path));
					await showSteps(page, 1);
					await openStep(page, 0);
					await gateFrames(page, file);
				}
				await press({ page }, selector);
				await gatedFrames(page);
				await browser.back();
				await at(page, address(w.path));
				const seen = (await historyMoves(page)).length;
				// Both panes stay mounted. Wait for Files.info's reply (the file's name and path), not just the send.
				await browser.evaluate(`window.gate.held[0][0].addEventListener("message", function replied({ data }) {
					const reply = new TextDecoder().decode(data);
					if (!reply.includes('"name":"app.ts"') || !reply.includes(${JSON.stringify(file)})) return;
					this.removeEventListener("message", replied);
					window.foundFile = true;
				})`);
				await releaseFrames(page);
				await browser.wait("window.foundFile === true");
				await browser.evaluate(PAINTED);
				await moved(page, seen, [], "no late file open after Back");
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-files-file], [data-files-link-found], [data-path-found]') === null`,
					),
					true,
				);
				// A new press on the entry Back landed on still opens it.
				await press({ page }, selector);
				await at(page, address(w.path, piece(w, file, FILE)));
				await text(w, "export const app = 1;");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	it("opens a file an answer names beside the conversation from its chip", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await named(w);
			await page.open(address(w.path));
			assert.deepEqual(await chips(w), [`@${join(w.dir, "notes.md")}`, `@${join(w.dir, MEMO)}`]);
			await settledArea(page);
			await page.browser.screenshot(join(SHOTS, "files-answer-chips.png"));
			await page.browser.click(SECOND_CHIP);
			await at(page, address(w.path, piece(w, join(w.dir, MEMO), FILE).map(encodeURIComponent)));
			await rendered(w, "memo line");
			await page.browser.settled("[data-files-pane-file]");
			await page.browser.screenshot(join(SHOTS, "files-markdown-desktop.png"));
			await page.browser.back();
			await at(page, address(w.path));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("drags a file's row and a folder's onto the composer's field as their chips, the drop zone saying so", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, ["~side", PANE]));
			await lists(w, "a.txt");
			const field = "[data-coding-session] [data-message]";
			const scrim = "[data-coding-session] [data-attach-drop-scrim]";
			// One drag's data from each row's dragstart, carried over the field and dropped there, as a pointer's drag.
			await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await page.browser.evaluate(`(() => {
				window.dragged = (name, phase) => {
					const data = window.dragData ?? new DataTransfer();
					window.dragData = data;
					const on = document.querySelector(
						phase === "dragstart" ? \`[data-files-entry="\${name}"]\` : ${JSON.stringify(field)},
					);
					on.dispatchEvent(new DragEvent(phase, { dataTransfer: data, bubbles: true, cancelable: true }));
					if (phase === "drop") window.dragData = undefined;
				};
			})()`);
			for (const name of ["a.txt", "src"]) {
				await page.browser.evaluate(`window.dragged(${JSON.stringify(name)}, "dragstart")`);
				await page.browser.evaluate(`window.dragged(${JSON.stringify(name)}, "dragover")`);
				if (name === "a.txt") {
					await page.browser.wait(`document.querySelector(${JSON.stringify(scrim)})?.hasAttribute("data-shown")`);
					assert.equal(await page.browser.text(scrim), "Drop to mention");
					await page.browser.screenshot(join(SHOTS, "files-drag-mention.png"));
				}
				await page.browser.evaluate(`window.dragged(${JSON.stringify(name)}, "drop")`);
			}
			const chips = `${field} [data-mention-type="pi.files.file"]`;
			await page.browser.wait(`document.querySelectorAll(${JSON.stringify(chips)}).length === 2`);
			assert.deepEqual(
				await page.browser.evaluate<string[]>(
					`[...document.querySelectorAll(${JSON.stringify(chips)})].map((chip) => chip.querySelector('[data-file-chip="said"]').textContent)`,
				),
				["@a.txt", "@src/"],
			);
			assert.equal(
				await page.browser.evaluate<boolean>(
					`document.querySelector(${JSON.stringify(field)}).textContent.includes(${JSON.stringify(w.dir)})`,
				),
				false,
				"no path inserted as text",
			);
			await page.browser.wait(`!document.querySelector(${JSON.stringify(scrim)}).hasAttribute("data-shown")`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("drags an answer's file chip onto the composer's field as its chip, its path the text", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await named(w);
			await page.open(address(w.path));
			await chips(w);
			const field = "[data-coding-session] [data-message]";
			await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			const text = await page.browser.evaluate<string>(`(() => {
				const data = new DataTransfer();
				const chip = document.querySelector(${JSON.stringify(SECOND_CHIP)});
				chip.dispatchEvent(new DragEvent("dragstart", { dataTransfer: data, bubbles: true, cancelable: true }));
				const on = document.querySelector(${JSON.stringify(field)});
				for (const phase of ["dragover", "drop"])
					on.dispatchEvent(new DragEvent(phase, { dataTransfer: data, bubbles: true, cancelable: true }));
				return data.getData("text/plain");
			})()`);
			assert.equal(text, join(w.dir, MEMO), "the full path for other targets");
			const chip = `${field} [data-mention-type="pi.files.file"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
			assert.equal(await page.browser.text(said(chip)), `@${join(w.dir, MEMO)}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("in an app that takes files, offers a dragged file's row, answers its address once, and plays the drag the app carries over the page; a folder's offers none", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			// The app's stand-in: its channel records what the page sends and answers its hello naming `fileDrag`.
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: APP_TAKING_FILES });
			await page.open(address(w.path, ["~side", PANE]));
			await lists(w, "a.txt");
			await page.browser.wait(`window.__sent.some((message) => message.kind === "ready")`);
			const start = (name: string) =>
				page.browser.evaluate(`document.querySelector('[data-files-entry="${name}"]').dispatchEvent(
					new DragEvent("dragstart", { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true }))`);
			await start("src");
			await start("a.txt");
			const drags = await page.browser.evaluate<unknown[]>(
				`window.__sent.filter((message) => message.kind === "drag")`,
			);
			assert.deepEqual(drags, [{ kind: "drag", version: 1, files: [{ file: "2.1", name: "a.txt" }] }]);
			await page.browser.evaluate(
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "download", version: 1, ask: 1, file: "2.1" } }))`,
			);
			await page.browser.wait(`window.__sent.some((message) => message.kind === "download")`);
			const [answer] = await page.browser.evaluate<{ readonly ask: number; readonly url: string }[]>(
				`window.__sent.filter((message) => message.kind === "download")`,
			);
			assert.equal(answer?.ask, 1);
			const url = answer?.url ?? "";
			assert.equal(new URL(url).origin, page.origin, "on the page's origin");
			assert.equal(await (await fetch(url)).text(), "first line", "the file's bytes, signed in by the address");
			assert.notEqual((await fetch(url)).status, 200, "once");
			// The app carries the drag over the page and drops it on the composer's field: the page plays it there.
			const field = "[data-coding-session] [data-message]";
			await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			const host = (detail: string) =>
				page.browser.evaluate(`(() => {
					const box = document.querySelector(${JSON.stringify(field)}).getBoundingClientRect();
					const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
					dispatchEvent(new CustomEvent("pi-host", { detail: ${detail} }));
				})()`);
			await host(`{ kind: "over", version: 1, at }`);
			const scrim = "[data-coding-session] [data-attach-drop-scrim]";
			await page.browser.wait(
				`document.querySelector(${JSON.stringify(scrim)}).dataset.attachDropScrim === "mentions"`,
			);
			await host(`{ kind: "drop", version: 1, at }`);
			const chip = `${field} [data-mention-type="pi.files.file"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
			assert.equal(await page.browser.text(said(chip)), "@a.txt");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("uploads in the Files pane", { skip: BROWSER_SKIP }, () => {
	it("land a picked file and a dropped one in the folder, asking before a name already there is replaced", async () => {
		const w = await filesWorld(DESKTOP);
		const source = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-pick-")));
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

describe("the Files pane for a reader without Use", { skip: BROWSER_SKIP }, () => {
	// Review: a saved address naming a link into the session's folder (`shortcut`, to `src/docs`) was judged by its
	// spelling, sent back to the working folder with the outside line.
	it("Files opens a linked folder by its resolved spot", async () => {
		const w = await filesWorld(DESKTOP, "participant");
		try {
			const { page } = w;
			const docs = join(w.dir, "src", "docs");
			await page.open(address(w.path, piece(w, join(w.dir, "shortcut"))));
			await showing(w, docs);
			await lists(w, "guide.md");
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-files-outside]") === null`),
				true,
				"no outside line",
			);
			assert.equal(
				await page.browser.evaluate<boolean>(
					`document.querySelector(${JSON.stringify(`[data-files-crumb="${join(w.dir, "src")}"]`)}) !== null && document.querySelector(${JSON.stringify(`[data-files-crumb="${w.dir}"]`)}) === null`,
				),
				true,
				"the crumbs go up to the session's folder, no further",
			);
			await at(page, address(w.path, piece(w, join(w.dir, "shortcut"))));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the Files pane on a phone", { skip: BROWSER_SKIP }, () => {
	it("opens at the session's location, and a file as a view of its own, Back landing on the conversation", async () => {
		const w = await filesWorld(PHONE);
		try {
			const { page } = w;
			await page.open(address(w.path));
			await addView(page, PANE);
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="a.txt"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "a.txt"), FILE)));
			await text(w, "first line");
			// The card's text fades in once read.
			await page.browser.wait(
				`document.querySelector("[data-files-text]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pane-file-phone.png"));
			// From one view to another is a replace on a phone: Back lands on the conversation.
			await page.browser.back();
			await at(page, address(w.path));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("opens a file an answer names from its chip as a view of its own, Back landing on the conversation", async () => {
		const w = await filesWorld(PHONE);
		try {
			const { page } = w;
			await named(w);
			await page.open(address(w.path));
			assert.deepEqual(await chips(w), [`@${join(w.dir, "notes.md")}`, `@${join(w.dir, MEMO)}`]);
			await settledArea(page);
			await page.browser.screenshot(join(SHOTS, "files-answer-chips-phone.png"));
			await page.browser.click(SECOND_CHIP);
			await at(page, address(w.path, piece(w, join(w.dir, MEMO), FILE).map(encodeURIComponent)));
			await rendered(w, "memo line");
			await page.browser.back();
			await at(page, address(w.path));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("says a PDF can't be shown where the browser has no viewer for it", async () => {
		const w = await filesWorld(PHONE);
		try {
			const { page } = w;
			await writeFile(join(w.dir, "doc.pdf"), ONE_PAGE_PDF);
			// Chrome on Android: no viewer for PDFs in a page.
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `Object.defineProperty(Navigator.prototype, "pdfViewerEnabled", { get: () => false });`,
			});
			await page.open(address(w.path, piece(w, join(w.dir, "doc.pdf"), FILE)));
			// Either way the card settles: on what it says, or on the frame a browser with a viewer gets.
			await page.browser.wait(
				`document.querySelector("[data-files-pdf]") !== null || document.querySelector("[data-files-file]")?.textContent.includes("can't show PDFs") === true`,
			);
			assert.equal(
				await page.browser.evaluate<boolean>(
					`document.querySelector("[data-files-pdf]") === null && document.querySelector("[data-files-file]").textContent.includes("This browser can't show PDFs here.")`,
				),
				true,
				"no frame: it says to download it",
			);
			await page.browser.settled("[data-files-file]");
			await page.browser.screenshot(join(SHOTS, "files-pdf-phone.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
