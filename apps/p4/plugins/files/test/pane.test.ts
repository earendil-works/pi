// The Files pane in the coding app's session frame (`files-pane.tsx`, `spot.ts`, `start.ts`, `file-link.tsx`): its
// header toggle opens it at the session's location; a folder opens a step deeper (a push), the path bar a step up; a
// file shows its text; the piece is `<machine>/<path…>`, so a reload lands on the file and Back returns to the folder;
// a refused path says so; without a location it starts at This device's home, or says no machine is there; a read tool
// card's path opens the file beside the conversation; on a phone the same in the side sheet; a file picked or dropped
// lands in the folder, a name already there (a dangling link too) asked first, and Cancel during the name's check or
// the upload's address lands nothing. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type MachineId,
	MachineV1,
	type SessionId,
	SessionWorkspace,
	sessionOf,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { within } from "../../../test/until.ts";
import { Project } from "../../coding/contract.ts";
import { address, moved, settledArea, visible } from "../../coding/test/area-world.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { AgentStore } from "../../sessions/store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { BY } from "../../things/test/kind-server.ts";
import { at, historyMoves, recordHistory } from "../../things/test/test-app-page.ts";
import { FilesPane } from "../contract.web.ts";

/** Writes a finished tool call into a session's conversation. */
const ANSWER = "test/plugins/transcript-answer";

/** A page on a session whose location is a folder of the case's own, `dir`, holding `a.txt` and `src/app.ts`. */
type FilesWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly session: SessionId;
	readonly device: MachineId;
	readonly dir: string;
	close(): Promise<void>;
};

/**
 * How a case's session starts: at the case's folder (`at`), or with no location, read by the owner (`nowhere`) or by
 * Leo, an editor of the project who sees no This device (`hidden`).
 */
type Start = "at" | "nowhere" | "hidden";

/** The world at `viewport` with its session started as `start`, its page recording history. */
async function filesWorld(viewport: Viewport, start: Start = "at"): Promise<FilesWorld> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-pane-")));
	await writeFile(join(dir, "a.txt"), "first line");
	await mkdir(join(dir, "src"));
	await writeFile(join(dir, "src", "app.ts"), "export const app = 1;");
	// Not made yet: the ids before the rows are made.
	const made = { path: [] as WorkspaceId[], session: ids.session(""), device: ids.thing("", MachineV1) };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ANSWER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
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
					made.session = sessionOf(await make(SessionWorkspace.name, project, "Deploy fix", { location }));
					made.path = [pi, project, made.session];
					if (start !== "at") {
						const agents = await rctx.get(AgentStore, {});
						const [agent] = (await agents.agents.ofSession.page({ session: made.session }, 1, ctx)).items;
						await agents.moveLocation({ agentThing: agent!.agentThing, location: null }, ctx);
					}
					const owner = (await store.machineOwner({}, ctx)).person;
					if (start !== "hidden") return { kind: "person", person: owner, name: "Anna" } as const;
					const { link } = await store.createInvite(
						{ workspace: project, role: "editor", by: { kind: "person", person: owner } },
						ctx,
					);
					const redeemed = await store.redeemInvite({ link, name: "Leo" }, ctx);
					if (redeemed.kind !== "made") throw new Error(`an invite redeemed as ${redeemed.kind}`);
					const party = { kind: "person", person: redeemed.person } as const;
					await store.setRole({ workspace: pi, thing: made.device, party, role: "none", source: BY, by: BY }, ctx);
					return { kind: "person", person: redeemed.person, name: "Leo" } as const;
				}, ctx),
		},
		context,
	);
	await recordHistory(page);
	return {
		page,
		...made,
		dir,
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** The pane's piece for `path` on This device. */
const piece = (w: FilesWorld, path: string) => ["~side", FilesPane.part, w.device, ...path.split("/").filter(Boolean)];

/** Waits until the pane shows `path`. */
const showing = (w: FilesWorld, path: string) =>
	w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-files-path="${path}"]`)}) !== null`);

/** Waits until the pane shows a file's text holding `text`. */
const text = (w: FilesWorld, words: string) =>
	w.page.browser.wait(
		`document.querySelector("[data-files-text]")?.textContent.includes(${JSON.stringify(words)}) === true`,
	);

/** Picks the files at `paths` in the folder's file picker, as the device's picker would. */
async function pick(w: FilesWorld, paths: readonly string[]): Promise<void> {
	const { result } = (await w.page.browser.call("Runtime.evaluate", {
		expression: `document.querySelector("[data-files-picker]")`,
	})) as { readonly result: { readonly objectId: string } };
	await w.page.browser.call("DOM.setFileInputFiles", { files: paths, objectId: result.objectId });
}

/** Drops a file named `name` holding `text` on the folder. */
async function drop(w: FilesWorld, name: string, text: string): Promise<void> {
	await w.page.browser.evaluate(`(() => {
		const files = new DataTransfer();
		files.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}));
		document.querySelector("[data-files-drop]").dispatchEvent(new DragEvent("drop", { dataTransfer: files, bubbles: true }));
	})()`);
}

/**
 * Holds back the `nth` frame the page's links send naming `text` (a call's arguments name the file), until
 * `window.heldCall()` sends it.
 */
async function holdCall(w: FilesWorld, text: string, nth: number): Promise<void> {
	await w.page.browser.evaluate(`(() => {
		const send = WebSocket.prototype.send;
		let seen = 0;
		WebSocket.prototype.send = function (data) {
			const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer ?? data);
			if (new TextDecoder().decode(bytes).includes(${JSON.stringify(text)}) && ++seen === ${nth}) {
				window.heldCall = () => send.call(this, data);
				return;
			}
			return send.call(this, data);
		};
	})()`);
}

/** Waits until the folder lists `name`. */
const lists = (w: FilesWorld, name: string) =>
	w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-files-entry="${name}"]`)}) !== null`);

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: FilesWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

describe("the Files pane on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens at the session's location, moves down and up, shows a file, and reload and Back land", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${FilesPane.part}']`);
			await at(page, address(w.path, ["~side", FilesPane.part]));
			await showing(w, w.dir);
			seen = await moved(page, seen, ["pushState"], "the toggle opens the pane");
			await settledArea(page);
			await page.browser.click(`[data-files-entry="src"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "src"))));
			seen = await moved(page, seen, ["pushState"], "a folder is a step");
			await settledArea(page);
			await page.browser.click(`[data-files-entry="app.ts"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "src", "app.ts"))));
			await text(w, "export const app = 1;");
			assert.equal(await visible(page, "[data-files-text]"), true);
			await page.open(address(w.path, piece(w, join(w.dir, "src", "app.ts"))));
			await text(w, "export const app = 1;");
			await page.browser.back();
			await at(page, address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			await settledArea(page);
			await page.browser.click(`[data-files-step=${JSON.stringify(w.dir)}]`);
			await at(page, address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("says why a path is refused", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const data = await realpath(w.page.server.dataDir);
			await w.page.open(address(w.path, piece(w, data)));
			await w.page.browser.wait(
				`document.querySelector("[data-files-failed]")?.textContent === "This folder is Pi's own."`,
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
			await w.page.open(address(w.path, ["~side", FilesPane.part]));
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
			await w.page.open(address(w.path, ["~side", FilesPane.part]));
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
			await page.browser.click(`[data-coding-side-toggle='${FilesPane.part}']`);
			await showing(w, w.dir);
			await settledArea(page);
			await page.browser.click(`[data-files-entry="a.txt"]`);
			await at(page, address(w.path, piece(w, join(w.dir, "a.txt"))));
			await text(w, "first line");
			assert.equal(await visible(page, "[data-files-text]"), true);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
