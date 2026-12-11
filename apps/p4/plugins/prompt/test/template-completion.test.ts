// The prompt templates' `/` completion on the page (`template-completion.tsx`). Its ranking (`matchingTemplates`): a
// bare query lists every template the switches turn on, each hinted by its argument hint and description and inserting
// `/<name> `; a switch off leaves its templates out; of a name both folders have, the project's, or the user's while the
// project switch is off. In a browser, in the coding app at the phone's and the desktop's
// widths, a project's session working in a folder of the case's own holding the project template `review` (argument
// hint `[focus]`), the user's template `revise` in This device's home: `/` at the very start of a message lists it with
// its hint and description; `/` after text, or after a leading space, offers nothing; a pick inserts `/review ` as plain
// text, the caret after it; the project's start screen, before any session, offers it too; with the project switch off
// it is not offered; with no prompt templates thing in effect nothing is. Browser cases skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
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
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type TemplatesId, TemplatesKind } from "../contract.ts";
import { matchingTemplates } from "../found-search.ts";
import type { FoundTemplates, Template } from "../templates-list.ts";

/** A template found in a project's `.pi/prompts` (`project`) or a home's (`user`). */
const template = (name: string, description: string, argumentHint?: string, source: Template["source"] = "project") =>
	({
		name,
		description,
		...(argumentHint === undefined ? {} : { argumentHint }),
		path: `/work/.pi/prompts/${name}.md`,
		source,
	}) satisfies Template;

/** A look that found `templates`. */
const found = (...templates: Template[]): FoundTemplates => ({ kind: "found", templates });

describe("which templates `/` lists", () => {
	const templates = found(
		template("review", "Review the staged changes", "[focus]"),
		template("summarize", "Summarize the conversation", undefined, "user"),
	);

	it("lists every template for a bare query, each hinted by its argument hint and description, inserting its name", () => {
		assert.deepEqual(
			matchingTemplates(templates, { user: true, project: true }, "").map(({ label, hint, insert }) => ({
				label,
				hint,
				insert,
			})),
			[
				{ label: "review", hint: "[focus] · Review the staged changes", insert: "/review " },
				{ label: "summarize", hint: "Summarize the conversation", insert: "/summarize " },
			],
		);
	});

	it("leaves out the templates of a switch that is off", () => {
		const labels = matchingTemplates(templates, { user: false, project: true }, "").map((item) => item.label);
		assert.deepEqual(labels, ["review"]);
	});

	it("offers the user's template of a name the project has too while the project switch is off", () => {
		const both = found(template("review", "The project's review"), {
			...template("review", "The user's review", undefined, "user"),
			path: "/home/.pi/p4/prompts/review.md",
		});
		const hints = matchingTemplates(both, { user: true, project: false }, "").map(({ label, hint }) => [label, hint]);
		assert.deepEqual(hints, [["review", "The user's review"]]);
	});

	it("offers only the project's template of a name the user has too while both switches are on", () => {
		const both = found(template("review", "The project's review"), {
			...template("review", "The user's review", undefined, "user"),
			path: "/home/.pi/p4/prompts/review.md",
		});
		const hints = matchingTemplates(both, { user: true, project: true }, "").map(({ label, hint }) => [label, hint]);
		assert.deepEqual(hints, [["review", "The project's review"]]);
	});
});

/** The address of `path` in the coding app. */
const address = (path: readonly WorkspaceId[]) => `/w/${path.join("/")}?app=pi.coding.app`;

/** A page on a project's session working in a folder holding the project template `review`, the user's `revise`. */
type TemplateWorld = {
	readonly page: OpenedPage;
	/** Pi, the project, the session. */
	readonly path: readonly WorkspaceId[];
	close(): Promise<void>;
};

/** The world at `viewport`, signed in as the owner, open at `addressOf` its path, once `field` shows. */
async function templateWorld(
	viewport: Viewport,
	addressOf: (path: readonly WorkspaceId[]) => string,
	field: string,
): Promise<TemplateWorld> {
	const work = await realpath(await mkdtemp(join(tmpdir(), "p4-template-completion-")));
	await mkdir(join(work, ".pi/prompts"), { recursive: true });
	await writeFile(
		join(work, ".pi/prompts/review.md"),
		'---\ndescription: Review the staged changes\nargument-hint: "[focus]"\n---\nReview the staged changes.\n',
	);
	const made = { path: [] as WorkspaceId[] };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const things = await rctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					const machine = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					const project = (
						await makeWorkspace(
							things,
							Project,
							{ workspace: pi, name: "webshop", input: { folder: ids.folder(work) }, by: BY },
							ctx,
						)
					).workspace;
					const location = { machine, folder: ids.folder(work) };
					const session = sessionOf(
						(
							await makeWorkspace(
								things,
								SessionWorkspace,
								{ workspace: project, name: "Fix", input: { location }, by: BY },
								ctx,
							)
						).workspace,
					);
					made.path = [pi, project, session];
					const owner = await things.owner({}, ctx);
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await mkdir(join(page.server.home, ".pi/p4/prompts"), { recursive: true });
	await writeFile(join(page.server.home, ".pi/p4/prompts/revise.md"), "Revise the last answer.\n");
	await page.open(addressOf(made.path));
	await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
	return {
		page,
		path: made.path,
		close: async () => {
			try {
				await page.close(context);
			} finally {
				await rm(work, { recursive: true, force: true });
			}
		},
	};
}

/** The session's composer, and the start screen's. */
const SESSION_FIELD = "[data-coding-session] [data-message]";
const START_FIELD = "[data-coding-start-composer] [data-message]";

/** The template's item in the list, once the list answers. */
const ITEM = `[data-suggestions]:not([data-stale]) [data-suggestion="review"]`;

/** Types `text` at `field`'s caret: focused where it is (a press would aim at a box that may still move). */
async function typeIn(w: TemplateWorld, field: string, text: string): Promise<void> {
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(field)}).focus()`);
	await w.page.browser.call("Input.insertText", { text });
}

/** Whether `selector` is shown: drawn, not hidden, not transparent. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** The text of `field` as the person sees it (the editor's zero-width characters and no-break spaces made plain). */
const fieldText = (field: string) =>
	`document.querySelector(${JSON.stringify(field)}).textContent.replaceAll("\\u200b", "").replaceAll("\\u00a0", " ")`;

/** Waits until `field` reads `text`. */
async function fieldReads(w: TemplateWorld, field: string, text: string): Promise<void> {
	await w.page.browser.wait(`${fieldText(field)} === ${JSON.stringify(text)}`);
}

/**
 * Picks the template from the list by a press on its row, once its row stayed in place for three polls running: the
 * list grows upward from the field, so a group arriving later moves the rows above it.
 */
async function pickTemplate(w: TemplateWorld): Promise<void> {
	const { browser } = w.page;
	await browser.wait(shown(ITEM));
	await browser.wait(`(() => {
		const r = document.querySelector(${JSON.stringify(ITEM)})?.getBoundingClientRect();
		if (r === undefined) return false;
		const now = r.x + "," + r.y;
		const last = window.__pressed;
		window.__pressed = { now, same: last?.now === now ? last.same + 1 : 0 };
		return window.__pressed.same >= 3;
	})()`);
	await browser.evaluate("delete window.__pressed");
	await browser.click(ITEM);
}

/** Types `text` into the session's composer and asserts no list opened for it. */
async function offersNothing(w: TemplateWorld, text: string): Promise<void> {
	await typeIn(w, SESSION_FIELD, text);
	await fieldReads(w, SESSION_FIELD, text);
	// The trigger's match is read in the render that shows the text: a list for it would be there now.
	assert.equal(await w.page.browser.evaluate<boolean>(`document.querySelector("[data-suggestions]") === null`), true);
}

/** Turns the seeded prompt templates thing off at the project: no templates thing is in effect there and below. */
async function disableTemplates(w: TemplateWorld): Promise<void> {
	const server = w.page.server;
	const one = await server.host.get(OneThing, { kind: TemplatesKind.name }, context);
	// The seeded thing of the prompt templates kind.
	const thing = (await until(one.thing, (id) => id !== "", within("Pi's templates", context))) as TemplatesId;
	const principal = await owner(server, context);
	await server.host.root(
		async (ctx) => {
			const project = await ctx.get(Workspace, { workspace: w.path[1]! });
			await withTicks(project, "hide")!.hideThing({ thing, shown: false }, ctx);
		},
		context,
		{ principal },
	);
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: TemplateWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "desktop", viewport: DESKTOP },
	{ name: "phone", viewport: PHONE },
];

describe("the prompt templates' `/` completion", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`lists the templates at the very start of a message, with hint and description (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				await typeIn(w, SESSION_FIELD, "/rev");
				await w.page.browser.wait(shown(ITEM));
				assert.match(await w.page.browser.text(ITEM), /\[focus\] · Review the staged changes/);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`offers nothing for a / after text (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				await offersNothing(w, "use /rev");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`offers nothing for a / after a leading space (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				await offersNothing(w, " /rev");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`inserts the template's name and a space when picked, the caret after them (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				await typeIn(w, SESSION_FIELD, "/rev");
				await pickTemplate(w);
				await fieldReads(w, SESSION_FIELD, "/review ");
				await w.page.browser.call("Input.insertText", { text: "auth.ts" });
				await fieldReads(w, SESSION_FIELD, "/review auth.ts");
				assert.equal(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector(${JSON.stringify(SESSION_FIELD)}).querySelector("[data-chip-id]") === null`,
					),
					true,
					"plain text, no chip",
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`lists the templates on the start screen, before any session (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, (path) => `/-/~new/${path[1]}?app=pi.coding.app`, START_FIELD);
			try {
				await typeIn(w, START_FIELD, "/rev");
				await w.page.browser.wait(shown(ITEM));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`leaves out the project's templates while the project switch is off (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				const one = await w.page.server.host.get(OneThing, { kind: TemplatesKind.name }, context);
				// The seeded thing of the prompt templates kind.
				const thing = (await until(one.thing, (id) => id !== "", within("Pi's templates", context))) as TemplatesId;
				const ref = await w.page.server.host.get(TemplatesKind.contract, { workspace: w.path[0]!, thing }, context);
				await withTicks(ref, "edit")!.set({ project: false }, context);
				await typeIn(w, SESSION_FIELD, "/re");
				// The user's template comes in the same report: the source answered without the project's.
				await w.page.browser.wait(shown(`[data-suggestions]:not([data-stale]) [data-suggestion="revise"]`));
				assert.equal(
					await w.page.browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(ITEM)}) === null`),
					true,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`offers no templates where no prompt templates setting is in effect (${look.name})`, async () => {
			const w = await templateWorld(look.viewport, address, SESSION_FIELD);
			try {
				await disableTemplates(w);
				await typeIn(w, SESSION_FIELD, "/re");
				await w.page.browser.wait(
					`document.querySelector("[data-suggestions]:not([data-stale])")?.textContent.includes("Nothing found") === true`,
				);
				assert.equal(
					await w.page.browser.evaluate<boolean>(`document.querySelector("[data-suggestion]") === null`),
					true,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}
});
