// The `@` path completion of the `file` mention type (`file-mention-web.tsx`, `file-open.ts`, `Files.complete`;
// ERNDL-710's follow-up), in the coding app's session frame on a session working in `base/work`, a folder of the
// case's own, phone and desktop: `@../` lists the folder above the working one, a folder picked goes on inside it (the
// query its path, no chip yet) and a file picked is mentioned and sent; `@/` from the root, with a nested descent to a
// file inside the working folder (said relative); `@~/` from the home folder (said `~/…`; a home of the case's own,
// never the real one); "Mention this folder", the first item, mentions the folder listed, first also over another
// source's match (`@./pi`: the agent `pi` isn't offered for a path); a folder named with a space is mentioned, not gone
// into; a step shows 12 of a folder's entries on a desktop, 6 on a phone. Pi's data folder is neither listed in its
// parent nor reachable by typing its path; a burst of typing within one step reads the folder once, for the name it
// settles on.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type MachineId,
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
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { Project } from "../../coding/contract.ts";
import { address } from "../../coding/test/side-world.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { BY } from "../../things/test/kind-server.ts";
import { pathLabel } from "../file-open.ts";

/**
 * A page on a session working in `base/work` (holding `src/app.ts` and `My Notes/`), beside `base/other` (holding
 * `notes.md`) and `base/many` (15 files), with a home folder of the case's own (`home`, holding `docs/a.txt`): the
 * server's This device reads its home from `HOME`, set for the case.
 */
type PathWorld = {
	readonly page: OpenedPage;
	readonly base: string;
	readonly work: string;
	readonly home: string;
	close(): Promise<void>;
};

/** The world at `viewport`, its page on the session's composer. */
async function pathWorld(viewport: Viewport): Promise<PathWorld> {
	const base = await realpath(await mkdtemp(join(tmpdir(), "p4-path-completion-")));
	const work = join(base, "work");
	await mkdir(join(work, "src"), { recursive: true });
	await writeFile(join(work, "src", "app.ts"), "export const app = 1;");
	await mkdir(join(work, "My Notes"));
	await mkdir(join(base, "other"));
	await writeFile(join(base, "other", "notes.md"), "notes");
	await mkdir(join(base, "many"));
	await Promise.all(Array.from({ length: 15 }, (_, n) => writeFile(join(base, "many", `entry-${n}.txt`), "")));
	const home = await realpath(await mkdtemp(join(tmpdir(), "p4-path-completion-home-")));
	await mkdir(join(home, "docs"));
	await writeFile(join(home, "docs", "a.txt"), "a");
	// The case's own home for This device: the real one is never written or listed.
	const realHome = process.env.HOME;
	process.env.HOME = home;
	let path: WorkspaceId[] = [];
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					const device = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					await starterOpensWith(store, pi, ctx);
					const make = (kind: typeof Project.name, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					const project = await make(Project.name, pi, "webshop", { folder: work });
					const location = { machine: device, folder: work };
					path = [pi, project, sessionOf(await make(SessionWorkspace.name, project, "Deploy fix", { location }))];
					const owner = (await store.machineOwner({}, ctx)).person;
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await page.open(address(path));
	await page.browser.wait(`document.querySelector("[data-coding-session] [data-message]") !== null`);
	return {
		page,
		base,
		work,
		home,
		close: async () => {
			await page.close(context);
			if (realHome === undefined) delete process.env.HOME;
			else process.env.HOME = realHome;
			await rm(base, { recursive: true, force: true });
			await rm(home, { recursive: true, force: true });
		},
	};
}

/** How `path` is said in the world (`pathLabel` with its working and home folders). */
const said = (w: PathWorld, path: string) => pathLabel(path, w.work, w.home);

/** The suggestion `label` shown, answering the current query. */
const shown = (label: string) =>
	`document.querySelector(${JSON.stringify(`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`)}) !== null`;

/** The label of the suggestion highlighted now (none: `""`). */
const HIGHLIGHTED = `document.querySelector("[data-suggestions] [data-highlighted]")?.dataset.suggestion ?? ""`;

/** Highlights suggestion `label` with the arrow keys, then picks it with Enter (a press would aim at a moving box). */
async function choose(w: PathWorld, label: string): Promise<void> {
	const { browser } = w.page;
	await browser.wait(shown(label));
	for (let step = 0; (await browser.evaluate<string>(HIGHLIGHTED)) !== label; step++) {
		assert.ok(step < 40, `${label} never highlighted`);
		const before = await browser.evaluate<string>(HIGHLIGHTED);
		for (const type of ["rawKeyDown", "keyUp"])
			await browser.call("Input.dispatchKeyEvent", {
				type,
				key: "ArrowDown",
				code: "ArrowDown",
				windowsVirtualKeyCode: 40,
			});
		await browser.wait(`(${HIGHLIGHTED}) !== ${JSON.stringify(before)}`);
	}
	await browser.enter();
}

/**
 * Types `text` into the empty field: focused where it is (a press would aim at a box the notices above it may still
 * move), then waited for.
 */
async function typeIn(w: PathWorld, text: string): Promise<void> {
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(MESSAGE)}).focus()`);
	await w.page.browser.call("Input.insertText", { text });
	await reads(w, text);
}

/** Waits until the field holds a file mention chip. */
const chipped = (w: PathWorld) =>
	w.page.browser.wait(`document.querySelector('[data-message] [data-mention-type="pi.files.file"]') !== null`);

/** Waits until the field's text holds `text`. */
const reads = (w: PathWorld, text: string) =>
	w.page.browser.wait(
		`document.querySelector("[data-coding-session] [data-message]").textContent.includes(${JSON.stringify(text)})`,
	);

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: PathWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

/** Runs `body` in a world at `viewport`, closed after. */
async function inWorld(viewport: Viewport, body: (w: PathWorld) => Promise<void>): Promise<void> {
	const w = await pathWorld(viewport);
	try {
		await body(w);
		noErrors(w);
	} finally {
		await w.close();
	}
}

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "desktop", viewport: DESKTOP },
	{ name: "phone", viewport: PHONE },
];

const MESSAGE = "[data-coding-session] [data-message]";

describe("the @ path completion", { skip: BROWSER_SKIP }, () => {
	it("Mention this folder, the first item, mentions the folder listed", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@../");
			await browser.wait(shown(said(w, w.base)));
			assert.equal(await browser.evaluate<string>(HIGHLIGHTED), said(w, w.base), "the folder itself first");
			await browser.enter();
			await chipped(w);
		});
	});

	for (const look of LOOKS) {
		it(`@../ lists the folder above; a folder picked goes on inside it, a file picked is sent (${look.name})`, async () => {
			await inWorld(look.viewport, async (w) => {
				const { browser } = w.page;
				await typeIn(w, "see @../");
				await browser.wait(shown(said(w, w.base)));
				await choose(w, said(w, join(w.base, "other")));
				await reads(w, "@../other/");
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector('[data-message] [data-mention-type]') === null`),
					true,
					"no chip for a folder gone into",
				);
				await choose(w, said(w, join(w.base, "other", "notes.md")));
				await chipped(w);
				await browser.click("[data-composer-send]");
				await browser.wait(
					`document.querySelector('[data-transcript-user] [data-mention-open="pi.files.file"]') !== null`,
				);
			});
		});

		it(`@/ goes down from the root to a file in the working folder, said relative (${look.name})`, async () => {
			await inWorld(look.viewport, async (w) => {
				const { browser } = w.page;
				await typeIn(w, "@/");
				await browser.wait(shown("/"));
				await browser.call("Input.insertText", { text: `${w.base.slice(1)}/` });
				await choose(w, said(w, w.work));
				await reads(w, `@${w.base}/work/`);
				await choose(w, "src");
				await reads(w, `@${w.base}/work/src/`);
				await choose(w, "src/app.ts");
				await chipped(w);
			});
		});

		// Opus and Astra, ERNDL-710 path completion review: a step showed 4 entries (2 on a phone) of its 20.
		it(`a step shows ${look.viewport.phone ? 6 : 12} of a folder's entries (${look.name})`, async () => {
			await inWorld(look.viewport, async (w) => {
				const { browser } = w.page;
				await typeIn(w, "@../many/");
				await browser.wait(shown(said(w, join(w.base, "many", "entry-0.txt"))));
				assert.equal(
					await browser.evaluate<number>(
						`document.querySelectorAll('[data-suggestions] [data-suggestion-group="pi.files.file"] [data-suggestion]').length`,
					),
					look.viewport.phone ? 6 : 12,
					"a step's entries shown",
				);
			});
		});

		it(`@~/ goes from the home folder, said ~/… (${look.name})`, async () => {
			await inWorld(look.viewport, async (w) => {
				const { browser } = w.page;
				await typeIn(w, "@~/");
				await browser.wait(shown("~"));
				await browser.call("Input.insertText", { text: "do" });
				await choose(w, "~/docs");
				await reads(w, "@~/docs/");
				await choose(w, "~/docs/a.txt");
				await chipped(w);
			});
		});
	}

	// Opus and Astra, ERNDL-710 path completion review: going into `My Notes` wrote `@./My Notes/`, which the `@` match
	// ends at, so the list closed with no chip.
	it("mentions a folder named with a space instead of going into it", async () => {
		await inWorld(DESKTOP, async (w) => {
			await typeIn(w, "@./My");
			await choose(w, "My Notes");
			await chipped(w);
		});
	});

	// Astra, ERNDL-710 path completion review: at `@./pi` the agent's group came first, so Enter picked the agent.
	it("puts Mention this folder first over another source's match: the agent isn't offered for a path", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@./pi");
			await browser.wait(shown(said(w, w.work)));
			assert.equal(
				await browser.evaluate<string>(HIGHLIGHTED),
				said(w, w.work),
				"Mention this folder highlighted first",
			);
			assert.equal(
				await browser.evaluate<boolean>(`document.querySelector('[data-suggestion="pi"]') === null`),
				true,
				"no agent for a path",
			);
		});
	});

	it("never lists Pi's data folder, nor reaches it by its typed path", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			const data = await realpath(w.page.server.dataDir);
			const parent = dirname(data);
			await typeIn(w, `@${parent}/${basename(data).slice(0, 2)}`);
			await browser.wait(shown(said(w, parent)));
			assert.equal(
				await browser.evaluate<boolean>(
					`document.querySelector(${JSON.stringify(`[data-suggestion=${JSON.stringify(said(w, data))}]`)}) === null`,
				),
				true,
				"the data folder not listed in its parent",
			);
			await browser.call("Input.insertText", { text: `${basename(data).slice(2)}/` });
			await browser.wait(
				`document.querySelector("[data-suggestions]:not([data-stale])")?.textContent.includes("Nothing found") === true`,
			);
			assert.equal(
				await browser.evaluate<boolean>(`document.querySelector("[data-suggestions] [data-suggestion]") === null`),
				true,
				"nothing reached by typing its path",
			);
		});
	});

	it("reads a step's folder once for a burst of typing, for the name it settles on", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, `@${w.work}/`);
			await browser.wait(shown("src"));
			// Every frame naming a completion's start beginning with `z`: one per folder read.
			await browser.evaluate(`(() => {
				window.steps = 0;
				const send = WebSocket.prototype.send;
				WebSocket.prototype.send = function (data) {
					const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer ?? data);
					if (new TextDecoder().decode(bytes).includes('"prefix":"z')) window.steps += 1;
					return send.call(this, data);
				};
			})()`);
			for (const letter of ["z", "q", "a"]) await browser.call("Input.insertText", { text: letter });
			// Answered for "zqa": the folder itself, `src` no more.
			await browser.wait(`${shown(said(w, w.work))} && document.querySelector('[data-suggestion="src"]') === null`);
			assert.equal(await browser.evaluate<number>("window.steps"), 1, "one read for the settled name");
		});
	});
});
