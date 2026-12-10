// The `@` path completion of the `file` mention type (`file-mention-web.tsx`, `file-source.ts`, `Files.complete`;
// ERNDL-710's follow-up), in the coding app's session frame on a session working in `base/work`, a folder of the
// case's own, phone and desktop: `@../` lists the folder above the working one, a folder gone into with Tab (the query
// its path, no chip yet) and a file picked is mentioned and sent; `@/` from the root, with a nested descent to a file
// inside the working folder (said relative); `@~/` from the home folder (said `~/…`; a home of the case's own, never
// the real one); a folder's label ends in a slash; Tab goes into a folder and Enter mentions it, a press on its row's
// arrow goes into it; the folder a step lists comes first where nothing is typed after its slash, and Enter mentions
// it; a space typed after a step's text makes the folder it names a chip (also named without its slash), which
// Backspace turns back into its text; a path typed out and sent goes as the mention it names, as words after Escape;
// no agent offered for a path (`@./pi`); a folder named with a space is mentioned, not gone into; a step shows 12 of a
// folder's entries on a desktop, 6 on a phone; a burst of typing within one step reads the folder once, for the name
// it settles on.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { address } from "../../coding/test/area-world.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { stepLabel } from "../file-open.ts";

/**
 * A page on a session working in `base/work` (holding `src/app.ts` and `My Notes/`), beside `base/other` (holding
 * `notes.md`) and `base/many` (15 files), with This device's home (`home`, the test server's own: the server option
 * `home`) holding `docs/a.txt`.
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
	let path: WorkspaceId[] = [];
	// This device's home: the test server's own (the real one is never written or listed).
	let home = "";
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					home = server.home;
					await mkdir(join(home, "docs"));
					await writeFile(join(home, "docs", "a.txt"), "a");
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
			await rm(base, { recursive: true, force: true });
		},
	};
}

/** How `path` is said in a step of a query not typed `~/` (`stepLabel`: relative in the working folder, else in full). */
const said = (w: PathWorld, path: string) => stepLabel(path, "/", w.work, w.home);

/** How folder `path` is said in the world: ending in a slash. */
const folder = (w: PathWorld, path: string) => `${said(w, path)}/`;

/** Presses `key` (`Tab`, `ArrowUp`, `Backspace`) in the field. */
async function press(w: PathWorld, key: "Tab" | "ArrowUp" | "Backspace"): Promise<void> {
	const code = { Tab: 9, ArrowUp: 38, Backspace: 8 }[key];
	for (const type of ["rawKeyDown", "keyUp"])
		await w.page.browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
}

/** Whether the list answers the current query with a step's entries. */
const STEP_ANSWERED = `document.querySelector('[data-suggestions]:not([data-stale]) [data-suggestion-group="pi.files.file"] [data-suggestion]') !== null`;

/** Whether the field holds no mention chip. */
const NO_CHIP = `document.querySelector('[data-message] [data-mention-type]') === null`;

/** The suggestion `label` shown, answering the current query. */
const shown = (label: string) =>
	`document.querySelector(${JSON.stringify(`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`)}) !== null`;

/** The label of the suggestion highlighted now (none: `""`). */
const HIGHLIGHTED = `document.querySelector("[data-suggestions] [data-highlighted]")?.dataset.suggestion ?? ""`;

/**
 * Highlights suggestion `label` with the arrow keys, then picks it with Enter, or goes into it with Tab (a press would
 * aim at a moving box).
 */
async function choose(w: PathWorld, label: string, key: "Enter" | "Tab" = "Enter"): Promise<void> {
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
	if (key === "Tab") await press(w, "Tab");
	else await browser.enter();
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

/** The text of the field's mention chip (none: `""`). */
const CHIP_TEXT = `document.querySelector('[data-message] [data-mention-type]')?.textContent ?? ""`;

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
	it("goes into a folder on Tab, and mentions it on Enter", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			const other = folder(w, join(w.base, "other"));
			await typeIn(w, "@../o");
			await browser.wait(shown(other));
			assert.equal(await browser.evaluate<string>(HIGHLIGHTED), other, "the folder the start names");
			await press(w, "Tab");
			await reads(w, "@../other/");
			assert.equal(await browser.evaluate<boolean>(NO_CHIP), true, "no chip for a folder gone into");
			// Back to the folder's name: Enter mentions it.
			await press(w, "Backspace");
			await browser.wait(`${shown(other)} && (${HIGHLIGHTED}) === ${JSON.stringify(other)}`);
			await browser.enter();
			await chipped(w);
			assert.equal(await browser.evaluate<string>(CHIP_TEXT), `@${other}`, "the folder's chip");
		});
	});

	it("goes into a folder at a press on its row's arrow", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			const other = folder(w, join(w.base, "other"));
			await typeIn(w, "@../o");
			// The list settled on this query (its rows stop moving), so the press lands on the arrow.
			await browser.wait(`${shown(other)} && (${HIGHLIGHTED}) === ${JSON.stringify(other)}`);
			await browser.click(`[data-suggestion=${JSON.stringify(other)}] [data-suggestion-enter]`);
			await reads(w, "@../other/");
			assert.equal(await browser.evaluate<boolean>(NO_CHIP), true, "no chip for a folder gone into");
		});
	});

	it("puts the folder a step lists first where nothing is typed after its slash, and Enter mentions it", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@../");
			await browser.wait(shown(folder(w, w.base)));
			assert.equal(await browser.evaluate<string>(HIGHLIGHTED), folder(w, w.base), "the folder listed, first");
			await browser.enter();
			await chipped(w);
			assert.equal(await browser.evaluate<string>(CHIP_TEXT), `@${folder(w, w.base)}`, "the folder's chip");
		});
	});

	it("makes a folder named without its slash a chip at a space typed after it", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@../other");
			await browser.wait(shown(folder(w, join(w.base, "other"))));
			await browser.call("Input.insertText", { text: " " });
			await chipped(w);
			assert.equal(await browser.evaluate<string>(CHIP_TEXT), `@${folder(w, join(w.base, "other"))}`);
		});
	});

	it("sends a path typed out as the mention it names", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "see @../other");
			await browser.wait(shown(folder(w, join(w.base, "other"))));
			await browser.click("[data-composer-send]");
			await browser.wait(
				`document.querySelector('[data-transcript-user] [data-mention-open="pi.files.file"]') !== null`,
			);
		});
	});

	it("sends a path typed out as words after Escape closed its list", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "see @../other");
			await browser.wait(shown(folder(w, join(w.base, "other"))));
			for (const type of ["rawKeyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: "Escape",
					code: "Escape",
					windowsVirtualKeyCode: 27,
				});
			await browser.wait(`document.querySelector("[data-suggestions]") === null`);
			await browser.click("[data-composer-send]");
			await browser.wait(`document.querySelector('[data-transcript-user]')?.textContent.includes("see @../other")`);
			assert.equal(
				await browser.evaluate<boolean>(
					`document.querySelector('[data-transcript-user] [data-mention-open]') === null`,
				),
				true,
				"the words, no mention",
			);
		});
	});

	it("makes the folder a step names a chip at a space typed after it, and Backspace its text again", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@../other/");
			await browser.wait(shown(folder(w, join(w.base, "other"))));
			await browser.call("Input.insertText", { text: " " });
			await chipped(w);
			assert.equal(
				await browser.evaluate<string>(`document.querySelector('[data-message] [data-mention-type]').textContent`),
				`@${folder(w, join(w.base, "other"))}`,
				"the folder's chip",
			);
			// The caret after the space typed: the first Backspace takes the space, the second the chip.
			await press(w, "Backspace");
			await press(w, "Backspace");
			await browser.wait(NO_CHIP);
			await reads(w, `@${folder(w, join(w.base, "other"))}`);
		});
	});

	for (const look of LOOKS) {
		it(`@../ lists the folder above; a folder picked goes on inside it, a file picked is sent (${look.name})`, async () => {
			await inWorld(look.viewport, async (w) => {
				const { browser } = w.page;
				await typeIn(w, "see @../");
				await browser.wait(shown(folder(w, w.base)));
				await choose(w, folder(w, join(w.base, "other")), "Tab");
				await reads(w, "@../other/");
				assert.equal(await browser.evaluate<boolean>(NO_CHIP), true, "no chip for a folder gone into");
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
				await browser.wait(STEP_ANSWERED);
				await browser.call("Input.insertText", { text: `${w.base.slice(1)}/` });
				await choose(w, folder(w, w.work), "Tab");
				await reads(w, `@${w.base}/work/`);
				await choose(w, "src/", "Tab");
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
				await browser.wait(shown("~/"));
				await browser.call("Input.insertText", { text: "do" });
				await choose(w, "~/docs/", "Tab");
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
			await choose(w, "My Notes/");
			await chipped(w);
		});
	});

	// Astra, ERNDL-710 path completion review: at `@./pi` the agent's group came first, so Enter picked the agent.
	it("offers no agent for a path", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, "@./pi");
			await browser.wait(shown(folder(w, w.work)));
			assert.equal(
				await browser.evaluate<string>(HIGHLIGHTED),
				folder(w, w.work),
				"the folder's row, the only item",
			);
			assert.equal(
				await browser.evaluate<boolean>(`document.querySelector('[data-suggestion="pi"]') === null`),
				true,
				"no agent for a path",
			);
		});
	});

	it("reads a step's folder once for a burst of typing, for the name it settles on", async () => {
		await inWorld(DESKTOP, async (w) => {
			const { browser } = w.page;
			await typeIn(w, `@${w.work}/`);
			await browser.wait(shown("src/"));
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
			// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
			await browser.evaluate(`(() => {
				for (const letter of ["z", "q", "a"]) document.execCommand("insertText", false, letter);
			})()`);
			// Answered for "zqa": the folder itself, `src` no more.
			await browser.wait(
				`${shown(folder(w, w.work))} && document.querySelector('[data-suggestion="src/"]') === null`,
			);
			assert.equal(await browser.evaluate<number>("window.steps"), 1, "one read for the settled name");
		});
	});
});
