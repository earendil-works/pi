// The `file` mention type on the page (`file-mention-web.tsx`, ERNDL-710), in the coding app's session frame on a
// session working in a folder of the case's own, phone and desktop: `@` lists the folder's files by their paths
// relative to it; a pick is sent as a chip, which in the transcript opens the File pane beside the conversation at the
// file (`OpenAt`'s `side`), and in the session's own view (no side pane) shows as a chip that is no button; a burst of
// typing within the pause runs one search for the query it settles on, not one per keystroke. A path an answer wrote (a
// code span with a line after it, a link's target, a `file://` address in the text) is a file's chip once the machine
// has the file, and opens it in the File pane; a path naming nothing stays as written. Before any session, on the
// coding app's start screen, `@` lists the files where the session would work (the composer's `location`); a folder's
// chip adds its folder as a scope, in a session and on the start screen, so its files are listed too, said in full
// (never relative to the working folder), and sent, opens the Files pane at the folder; on the start screen at Global,
// a workspace's chip adds the workspace, so its folder's files and the models a new session there gets are listed too.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { address } from "../../coding/test/area-world.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { at, pathTo } from "../../things/test/test-app-page.ts";
import { FilePane, FilesPane } from "../contract.web.ts";

/** The answer writer: it appends an answer to the session's conversation. */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/**
 * A page on a session working in `dir` (a project's folder), which holds `src/app.ts` and `zqabc.txt`, beside
 * `elsewhere` holding `zqnotes.md`, opened on the session or on the project's start screen (`field`: its composer's).
 */
type MentionWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly device: MachineId;
	readonly dir: string;
	readonly elsewhere: string;
	readonly field: string;
	close(): Promise<void>;
};

/**
 * Where a world's page opens: the session, its project's start screen, or the start screen at Global (no session
 * there yet).
 */
type Opened = "session" | "start" | "global";

/** The composers' fields, by where the page opens. */
const FIELDS: Readonly<Record<Opened, string>> = {
	session: "[data-coding-session] [data-message]",
	start: "[data-coding-start-composer] [data-message]",
	global: "[data-coding-start-composer] [data-message]",
};

/** The page's address, by where it opens. */
function addressOf(opened: Opened, path: readonly WorkspaceId[]): string {
	switch (opened) {
		case "session":
			return address(path);
		case "start":
			return `/-/~new/${path[1]}?app=pi.coding.app`;
		case "global":
			return `/-/~new/${path[0]}?app=pi.coding.app`;
	}
}

/** The world at `viewport`, its page on the session or the project's start screen. */
async function mentionWorld(viewport: Viewport, opened: Opened = "session"): Promise<MentionWorld> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-file-mention-")));
	await mkdir(join(dir, "src"));
	await writeFile(join(dir, "src", "app.ts"), "export const app = 1;");
	await writeFile(join(dir, "zqabc.txt"), "burst");
	const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "p4-file-mention-elsewhere-")));
	await writeFile(join(elsewhere, "zqnotes.md"), "notes");
	const made = { path: [] as WorkspaceId[], device: ids.thing("", MachineV1) };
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
					const session = sessionOf(await make(SessionWorkspace.name, project, "Deploy fix", { location }));
					made.path = [pi, project, session];
					const owner = (await store.machineOwner({}, ctx)).person;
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
		elsewhere,
		field,
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
			await rm(elsewhere, { recursive: true, force: true });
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

describe("a file mention", { skip: BROWSER_SKIP }, () => {
	it("runs one search for a burst typed within the pause, not one per keystroke", async () => {
		const w = await mentionWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// Every frame the page sends naming the burst's letters: a search's call names its query.
			await browser.evaluate(`(() => {
				window.searches = 0;
				const send = WebSocket.prototype.send;
				WebSocket.prototype.send = function (data) {
					const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer ?? data);
					if (new TextDecoder().decode(bytes).includes("zq")) window.searches += 1;
					return send.call(this, data);
				};
			})()`);
			// The list answers once first, so Files is held and live before the burst: each keystroke could search.
			await browser.type("[data-coding-session] [data-message]", "@");
			await browser.wait(
				`document.querySelector("[data-suggestions]:not([data-stale]) [data-suggestion]") !== null`,
			);
			await browser.evaluate("window.searches = 0");
			// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
			await browser.evaluate(`(() => {
				for (const letter of ["z", "q", "a", "b", "c"]) document.execCommand("insertText", false, letter);
			})()`);
			await browser.wait(
				`document.querySelector('[data-suggestions]:not([data-stale]) [data-suggestion="zqabc.txt"]') !== null`,
			);
			assert.equal(await browser.evaluate<number>("window.searches"), 1, "one search for the settled query");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	for (const look of LOOKS)
		it(`is picked from the folder's files, sent as a chip, and opens the file in the File pane (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				await browser.type("[data-coding-session] [data-message]", "see @app");
				await pick(w, "src/app.ts");
				await browser.wait(`document.querySelector('[data-message] [data-mention-type="pi.files.file"]') !== null`);
				await browser.click("[data-composer-send]");
				const chip = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(chip)}) !== null`);
				assert.equal(await browser.text(chip), "@src/app.ts");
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

/** Whether suggestion `label` is shown, answering the current query. */
const shown = (label: string) =>
	`document.querySelector(${JSON.stringify(`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`)}) !== null`;

/** Types `text` at the field's caret: focused where it is (a press would aim at a box that may still move). */
async function typeIn(w: MentionWorld, text: string): Promise<void> {
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(w.field)}).focus()`);
	await w.page.browser.call("Input.insertText", { text });
}

describe("a file mention before any session", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS)
		it(`lists the files where the session would work, on the start screen (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport, "start");
			try {
				await typeIn(w, "see @app");
				await pick(w, "src/app.ts");
				await w.page.browser.wait(
					`document.querySelector('[data-coding-start-composer] [data-message] [data-mention-type="pi.files.file"]') !== null`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
});

describe("a folder's chip", { skip: BROWSER_SKIP }, () => {
	for (const opened of ["session", "start"] as const)
		it(`adds its folder: its files are listed too, said in full (${opened})`, async () => {
			const w = await mentionWorld(DESKTOP, opened);
			try {
				const { browser } = w.page;
				await typeIn(w, `@${w.elsewhere}/`);
				await browser.wait(shown(`${w.elsewhere}/`));
				// "Mention this folder", first after the folder's slash: Enter mentions it (a space after the text would make
				// its chip too, but Elanor's query reaches only 64 characters back across a space, and a temporary folder's path
				// is longer).
				await browser.wait(
					`document.querySelector("[data-suggestions] [data-highlighted]")?.dataset.suggestion === ${JSON.stringify(`${w.elsewhere}/`)}`,
				);
				await browser.enter();
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${w.field} [data-mention-type="pi.files.file"]`)})?.textContent === ${JSON.stringify(`@${w.elsewhere}/`)}`,
				);
				await typeIn(w, " @zqnotes");
				await browser.wait(shown(`${w.elsewhere}/zqnotes.md`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	for (const look of LOOKS)
		it(`sent, opens the Files pane at the folder, not the File pane (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				await typeIn(w, "see @src/");
				await pick(w, "src/");
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${w.field} [data-mention-type="pi.files.file"]`)})?.textContent === "@src/"`,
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
		it(`is the file's chip once the machine has it, opening it in the File pane; else as written (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport);
			try {
				const { browser } = w.page;
				const session = sessionOf(w.path.at(-1)!);
				const text = `Changed \`src/app.ts:1\`, see [the notes](zqabc.txt) and file://${w.dir}/zqabc.txt, not \`gone.txt\`.`;
				await w.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text }, ctx),
					context,
				);
				await browser.wait(`document.querySelectorAll(${JSON.stringify(CHIPS)}).length === 3`);
				assert.deepEqual(
					await browser.evaluate<string[]>(
						`[...document.querySelectorAll(${JSON.stringify(CHIPS)})].map((chip) => chip.textContent)`,
					),
					["@src/app.ts:1", "@the notes", `@${w.dir}/zqabc.txt`],
				);
				assert.equal(
					await browser.text('[data-transcript-answer="final"] code'),
					"gone.txt",
					"a path naming nothing stays as written",
				);
				const chip = '[data-transcript-answer="final"] [data-mention-open="pi.files.file"]';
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
});
