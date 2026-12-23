// The `file` mention type on the page (`file-mention-web.tsx`, ERNDL-710; its chip `file-chip.tsx`), in the coding
// app's session frame on a session working in a folder of the case's own, what the transcript and a real browser need:
// a pick sent as a chip reading "This device › app.ts" and named so first, which in the transcript opens the File pane
// beside the conversation at the file (`OpenAt`'s `side`; phone), and in the session's own view (no side pane) shows as
// a chip that is no button. A picture's chip shows the picture full screen on a press (`picture-look.tsx`), its Open in
// tab the File pane at the file. A path an answer wrote (a code span with a line after it, a link's target, a
// `file://` address in the text) is a file's chip once the machine has the file, and opens it in the File pane; a path
// naming nothing stays as written. A folder's chip, sent, opens the Files pane at the folder (phone); on the start
// screen at Global, a workspace's chip adds the workspace, so its folder's files and the models a new session there
// gets are listed too. In component tests (`file-mention-web.component.test.tsx`, ERNDL-1768): one search for a burst
// of typing, the desktop's picks and sends, `@` on the start screen, and a folder's chip adding its folder as a scope.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { at, pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { FilePane, FilesPane } from "../contract.web.ts";

/** The answer writer: it appends an answer to the session's conversation. */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/**
 * A page on a session working in `dir` (a project's folder), which holds `src/app.ts`, `zqabc.txt` and `shot.png` (a
 * picture of `SHOT`'s size), opened on the
 * session or on the start screen at Global (`field`: its composer's).
 */
type MentionWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly device: MachineId;
	readonly dir: string;
	readonly field: string;
	close(): Promise<void>;
};

/** The picture `shot.png`'s size. */
const SHOT = { width: 320, height: 200 } as const;

/** A PNG of `width` by `height` pixels: a gradient in RGB, rows unfiltered. */
function png(width: number, height: number): Buffer {
	const rows = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const at = y * (width * 3 + 1) + 1 + x * 3;
			rows[at] = Math.round((255 * x) / width);
			rows[at + 1] = Math.round((255 * y) / height);
			rows[at + 2] = 160;
		}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	const chunk = (type: string, data: Buffer) => {
		const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc32(named));
		return Buffer.concat([length, named, sum]);
	};
	const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
	return Buffer.concat([
		signature,
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(rows)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** Where a world's page opens: the session, or the start screen at Global (no session there yet). */
type Opened = "session" | "global";

/** The composers' fields, by where the page opens. */
const FIELDS: Readonly<Record<Opened, string>> = {
	session: "[data-coding-session] [data-message]",
	global: "[data-coding-start-composer] [data-message]",
};

/** The page's address, by where it opens. */
function addressOf(opened: Opened, path: readonly WorkspaceId[]): string {
	switch (opened) {
		case "session":
			return address(path);
		case "global":
			return `/-/~new/${path[0]}?app=pi.coding.app`;
	}
}

/** The world at `viewport`, its page on the session or the start screen at Global. */
async function mentionWorld(viewport: Viewport, opened: Opened = "session"): Promise<MentionWorld> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-file-mention-")));
	await mkdir(join(dir, "src"));
	await writeFile(join(dir, "src", "app.ts"), "export const app = 1;");
	await writeFile(join(dir, "zqabc.txt"), "burst");
	await writeFile(join(dir, "shot.png"), png(SHOT.width, SHOT.height));
	const made = { path: [] as WorkspaceId[], device: ids.thing("", Machine) };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ANSWER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					const pi = store.pi;
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					made.device = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					await starterOpensWith(store, pi, ctx);
					const make = (kind: typeof Project.name, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					const project = await make(Project.name, pi, "webshop", { folder: dir });
					const location = { machine: made.device, folder: dir };
					const session = sessionOf(
						await make(SessionWorkspace.name, project, "Deploy fix", { location: { kind: "folder", location } }),
					);
					made.path = [pi, project, session];
					const owner = (await machineOwner(server, ctx)).person;
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	const field = FIELDS[opened];
	await page.open(addressOf(opened, made.path));
	await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
	return {
		page,
		...made,
		dir,
		field,
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: MentionWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

/**
 * Picks suggestion `label`, the list's first, once the list answers its query: by Enter, which picks the highlighted
 * item (a press would aim at the item's box while the popup may still be placing itself).
 */
async function pick(w: MentionWorld, label: string): Promise<void> {
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}][data-highlighted]`;
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(item)}) !== null`);
	await w.page.browser.enter();
}

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "desktop", viewport: DESKTOP },
	{ name: "phone", viewport: PHONE },
];

/** The accessible names of the page's buttons, as Chromium's accessibility tree has them. */
async function buttonNames(page: OpenedPage): Promise<readonly (string | undefined)[]> {
	// DevTools' answer, its shape as the protocol documents it.
	const tree = (await page.browser.call("Accessibility.getFullAXTree")) as {
		readonly nodes: readonly {
			readonly role?: { readonly value: string };
			readonly name?: { readonly value: string };
		}[];
	};
	return tree.nodes.filter((node) => node.role?.value === "button").map((node) => node.name?.value);
}

/** The phone's look: the runs whose desktop twin moved to component tests. */
const PHONE_LOOK = LOOKS[1]!;

describe("a file mention", { skip: BROWSER_SKIP }, () => {
	// The phone's run: the desktop's pick and send moved to component tests (`file-mention-web.component.test.tsx`).
	for (const look of [PHONE_LOOK])
		it(`is picked from the folder's files, sent as a chip, and opens the file in the File pane (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				await browser.type("[data-coding-session] [data-message]", "see @app");
				await pick(w, "src/app.ts");
				await browser.wait(`document.querySelector('[data-message] [data-mention-type="pi.files.file"]') !== null`);
				await browser.click("[data-composer-send]");
				const chip = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(`${chip} [data-file-chip="name"]`)}) !== null`);
				// Max's File chip: the path as the label says it, no machine (that is the tooltip's).
				assert.deepEqual(
					await browser.evaluate<(string | null)[]>(
						`["place", "name"].map((part) => document.querySelector(${JSON.stringify(chip)}).querySelector('[data-file-chip="' + part + '"]')?.textContent ?? null)`,
					),
					[null, "src/app.ts"],
					"the chip reads its path",
				);
				// Named by what it shows first (WCAG 2.5.3, "Label in Name"), then what it is.
				const names = (await buttonNames(w.page)).map((name) => name?.replaceAll(" ,", ","));
				assert.ok(names.includes("src/app.ts, file"), JSON.stringify(names));
				await browser.click(chip);
				const file = join(w.dir, "src", "app.ts");
				const piece = ["~side", FilePane.part, w.device, ...file.split("/").filter(Boolean)];
				await at(w.page, address(w.path, piece));
				await browser.wait(
					`document.querySelector("[data-files-text]")?.textContent.includes("export const app") === true`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	// Opus and Astra, ERNDL-710 review: the planned case of a session shown without a side pane.
	it("in the session's own view, with no side pane, is a chip and no button", async () => {
		const w = await mentionWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await browser.type("[data-coding-session] [data-message]", "see @app");
			await pick(w, "src/app.ts");
			await browser.wait(`document.querySelector('[data-message] [data-mention-type="pi.files.file"]') !== null`);
			await browser.click("[data-composer-send]");
			await browser.wait(
				`document.querySelector('[data-transcript-user] [data-mention-open="pi.files.file"]') !== null`,
			);
			await w.page.open(pathTo(w.path, "?view=pi.transcript.session"));
			const chip = `[data-transcript-user] [data-mention-type="pi.files.file"]`;
			await browser.wait(
				`document.querySelector(${JSON.stringify(chip)})?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) === true`,
			);
			assert.equal(
				await browser.evaluate<boolean>(
					`document.querySelector("[data-transcript-user] [data-mention-open]") === null`,
				),
				true,
				"the chip opens nothing where there is no side pane",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("a picture's chip", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS)
		it(`sent, shows the picture full screen on a press, Open in tab the File pane at it (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				await browser.type("[data-coding-session] [data-message]", "where @shot");
				await pick(w, "shot.png");
				await browser.wait(`document.querySelector('[data-message] [data-mention-type="pi.files.file"]') !== null`);
				await browser.click("[data-composer-send]");
				const chip = `[data-transcript-user] [data-mention-look][data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
				const before = await browser.evaluate<string>("location.pathname");
				await browser.click(chip);
				// The picture full screen at its own size, decoded: no pane opened under it.
				const picture = "[data-files-viewer] img";
				await browser.wait(
					`document.querySelector(${JSON.stringify(picture)})?.naturalWidth === ${SHOT.width} && document.querySelector("[data-files-viewer]").checkVisibility({ opacityProperty: true, visibilityProperty: true })`,
				);
				assert.equal(await browser.evaluate<string>("location.pathname"), before, "no pane opened");
				await browser.click("[data-files-viewer-open]");
				const file = join(w.dir, "shot.png");
				const piece = ["~side", FilePane.part, w.device, ...file.split("/").filter(Boolean)];
				await at(w.page, address(w.path, piece));
				await browser.wait(`document.querySelector("[data-files-viewer]") === null`);
				await browser.wait(`document.querySelector("[data-files-image]")?.naturalWidth === ${SHOT.width}`);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

/** Whether suggestion `label` is shown, answering the current query. */
const shown = (label: string) =>
	`document.querySelector(${JSON.stringify(`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`)}) !== null`;

/** Types `text` at the field's caret: focused where it is (a press would aim at a box that may still move). */
async function typeIn(w: MentionWorld, text: string): Promise<void> {
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(w.field)}).focus()`);
	await w.page.browser.call("Input.insertText", { text });
}

/** The `@` list against the line it completes, in px: what `LIST_PLACE` measures. */
type ListPlace = {
	/** The side of the trigger it opens on. */
	readonly side: string;
	/** Whether it overlaps the trigger's line. */
	readonly overlaps: boolean;
	readonly top: number;
	readonly bottom: number;
	readonly height: number;
	/** The window's height. */
	readonly window: number;
	/** The top of the trigger's line: the room above it. */
	readonly lineTop: number;
	/** Whether it holds more than it shows. */
	readonly scrolls: boolean;
	/** Its cap as drawn: ten rows, two group headings, and its padding and borders. */
	readonly cap: number;
};

/** Measures `ListPlace` on the page. */
const LIST_PLACE = `(() => {
	const field = document.querySelector(${JSON.stringify(FIELDS.session)});
	const popup = document.querySelector("[data-suggestions]");
	const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
	let at = null;
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		const index = node.data.lastIndexOf("@");
		if (index >= 0) at = [node, index];
	}
	const range = document.createRange();
	range.setStart(at[0], at[1]);
	range.setEnd(at[0], at[1] + 1);
	const line = range.getBoundingClientRect();
	const list = popup.getBoundingClientRect();
	const row = popup.querySelector('[role="option"]').getBoundingClientRect().height;
	const heading = popup.querySelector('[role="group"] > [aria-hidden]').getBoundingClientRect().height;
	const style = getComputedStyle(popup);
	const frame = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"]
		.reduce((sum, side) => sum + parseFloat(style[side]), 0);
	return {
		side: popup.closest("[data-side]").getAttribute("data-side"),
		overlaps: list.top < line.bottom && list.bottom > line.top,
		top: list.top,
		bottom: list.bottom,
		height: list.height,
		window: innerHeight,
		lineTop: line.top,
		scrolls: popup.scrollHeight > popup.clientHeight,
		cap: 10 * row + 2 * heading + frame,
	};
})()`;

/**
 * The windows the `@` list is placed in, each with what holds there: one with less room above the line than the list's
 * cap, where Base UI's popover fallback put the list beside the trigger, over the line being typed; one with more, where
 * the cap holds the list.
 */
const SIZES: readonly {
	readonly name: string;
	readonly viewport: Viewport;
	readonly claim: string;
	holds(place: ListPlace, seen: string): void;
}[] = [
	{
		name: "a short window",
		viewport: { ...DESKTOP, height: 480 },
		claim: "inside the window",
		holds: (place, seen) => {
			assert.ok(place.lineTop < place.cap, `less room above the line than the cap: ${seen}`);
			assert.ok(place.top >= 0 && place.bottom <= place.window, `inside the window: ${seen}`);
		},
	},
	{
		name: "a tall window",
		viewport: { ...DESKTOP, height: 900 },
		claim: "ten rows and two headings tall, scrolling the rest",
		holds: (place, seen) => {
			assert.ok(place.scrolls, `scrolls: ${seen}`);
			assert.ok(Math.abs(place.height - place.cap) <= 0.5, `as tall as its cap: ${seen}`);
		},
	},
];

describe("the `@` list's place", { skip: BROWSER_SKIP }, () => {
	for (const size of SIZES)
		it(`opens above or below the line it completes, never beside it over the line, ${size.claim} (${size.name})`, async () => {
			const w = await mentionWorld(size.viewport);
			try {
				const { browser } = w.page;
				await browser.type(w.field, "see @");
				// Four groups answered: more rows than the cap holds.
				await browser.wait(
					`document.querySelectorAll("[data-suggestions]:not([data-stale]) [data-suggestion-group]").length >= 4 && !document.querySelector("[data-suggestions]").textContent.includes("Searching")`,
				);
				await browser.settled("[data-suggestions]");
				const place = await browser.evaluate<ListPlace>(LIST_PLACE);
				const seen = JSON.stringify(place);
				assert.ok(place.side === "top" || place.side === "bottom", `opens above or below: ${seen}`);
				assert.equal(place.overlaps, false, `clear of the line it completes: ${seen}`);
				size.holds(place, seen);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

describe("a folder's chip", { skip: BROWSER_SKIP }, () => {
	// The phone's run: the desktop's pick and send moved to component tests (`file-mention-web.component.test.tsx`).
	for (const look of [PHONE_LOOK])
		it(`sent, opens the Files pane at the folder, not the File pane (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				await typeIn(w, "see @src/");
				await pick(w, "src/");
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${w.field} [data-mention-type="pi.files.file"] [data-file-chip="said"]`)})?.textContent === "@src/"`,
				);
				await browser.click("[data-composer-send]");
				const chip = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
				await browser.click(chip);
				const folder = join(w.dir, "src");
				const piece = ["~side", FilesPane.part, w.device, ...folder.split("/").filter(Boolean)];
				await at(w.page, address(w.path, piece));
				await browser.wait(`document.querySelector(${JSON.stringify(`[data-files-path="${folder}"]`)}) !== null`);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

describe("a workspace's chip on the start screen", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS)
		it(`adds the workspace: its files and its models are listed too (${look.name})`, async () => {
			// At Global, where a new session would work in This device's home: "work in @webshop" makes `@` look in
			// webshop's folder and at the models a new session there gets (a provider of webshop's own).
			const w = await mentionWorld(look.viewport, "global");
			try {
				const { browser } = w.page;
				const by = await owner(w.page.server, context);
				await testModelProvider(w.page.server, { workspace: w.path[1]!, by, name: "Webshop models" }, context);
				await typeIn(w, "work in @webshop");
				await pick(w, "webshop");
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${w.field} [data-mention-type="pi.mentions.workspace"]`)}) !== null`,
				);
				await typeIn(w, " and see @zqabc");
				await browser.wait(shown(`${w.dir}/zqabc.txt`));
				await typeIn(w, " with @faux");
				await browser.wait(shown("faux-1"));
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

describe("a path an answer wrote", { skip: BROWSER_SKIP }, () => {
	/** The answer's file chips. */
	const CHIPS = '[data-transcript-answer="final"] [data-mention-type="pi.files.file"]';

	for (const look of LOOKS)
		it(`is a code span's chip at once, opening its file when pressed; one naming nothing says so at the chip (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				const session = sessionOf(w.path.at(-1)!);
				const text = `Changed \`src/app.ts:1\`, see [the notes](zqabc.txt) and file://${w.dir}/zqabc.txt, not \`gone.txt\`.`;
				await w.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text }, ctx),
					context,
				);
				await browser.wait(`document.querySelectorAll(${JSON.stringify(CHIPS)}).length === 2`);
				assert.deepEqual(
					await browser.evaluate<string[]>(
						`[...document.querySelectorAll(${JSON.stringify(CHIPS)})].map((chip) => chip.querySelector('[data-file-chip="said"]').textContent)`,
					),
					["@src/app.ts:1", "@gone.txt"],
					"the code spans' paths; a link and a path in prose stay words",
				);
				const chips = '[data-transcript-answer="final"] [data-mention-open="pi.files.file"]';
				await browser.evaluate(
					`[...document.querySelectorAll(${JSON.stringify(chips)})].find((chip) => chip.querySelector('[data-file-chip="said"]').textContent === "@gone.txt").click()`,
				);
				// Nothing named gone.txt in the session's folder or below: said in a popover at the chip, the chip as it was.
				await browser.wait(`document.querySelector("[data-path-none]")?.textContent.includes("gone.txt") === true`);
				assert.equal(await browser.evaluate(`document.querySelectorAll(${JSON.stringify(CHIPS)}).length`), 2);
				for (const type of ["keyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "Escape",
						code: "Escape",
						windowsVirtualKeyCode: 27,
					});
				await browser.click(chips);
				const file = join(w.dir, "src", "app.ts");
				const piece = ["~side", FilePane.part, w.device, ...file.split("/").filter(Boolean)];
				await at(w.page, address(w.path, piece));
				await browser.wait(
					`document.querySelector("[data-files-text]")?.textContent.includes("export const app") === true`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});
