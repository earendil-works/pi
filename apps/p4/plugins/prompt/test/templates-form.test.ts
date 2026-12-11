// The prompt templates' Settings part in a browser (`templates-form.tsx`), in the coding app, at the phone's and the
// desktop's widths, Pi's prompt templates opened from a place's Settings. From a session: the templates offered where
// it works, under the switches, under "This session offers:", each its name, description, argument hint and file's
// full path, project ones first; a template file whose name a project template has listed as left out, naming that
// template's file, and offered once the project switch is off. From a project: those new sessions there offer,
// where its defaults start them. From Global: those of This device's home, and a switch turned off there takes its
// templates out. The session works on This device in a folder of the case's own, the user's templates in This
// device's home. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/p4/v1";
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
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type TemplatesId, TemplatesKind } from "../contract.ts";
import { TemplatesStore } from "../switches-store.ts";

/** A page on a Pi whose project's session works in `work`, with a project template there and user ones in the home. */
type TemplatesWorld = {
	readonly page: OpenedPage;
	/** Pi, the project, the session. */
	readonly path: readonly WorkspaceId[];
	/** Pi's prompt templates. */
	readonly thing: TemplatesId;
	/** The project template's file, the user template's, and a user template file left out (its name taken). */
	readonly review: string;
	readonly commit: string;
	readonly taken: string;
	close(): Promise<void>;
};

/** Writes `text` at `path`, making its folders; `path`. */
async function put(path: string, text: string): Promise<string> {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
	return path;
}

/** The world at `viewport`, signed in as the owner. */
async function templatesWorld(viewport: Viewport): Promise<TemplatesWorld> {
	const work = await realpath(await mkdtemp(join(tmpdir(), "p4-templates-form-")));
	const review = await put(
		join(work, ".pi/prompts/review.md"),
		'---\ndescription: Reviews code.\nargument-hint: "[focus]"\n---\nReview.\n',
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
					const session = (
						await makeWorkspace(
							things,
							SessionWorkspace,
							{
								workspace: project,
								name: "Fix",
								input: {
									location: { machine, folder: ids.folder(work) },
								},
								by: BY,
							},
							ctx,
						)
					).workspace;
					made.path = [pi, project, session];
					const owner = await things.owner({}, ctx);
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	const commit = await put(join(page.server.home, ".pi/p4/prompts/commit.md"), "Writes commits.\n");
	const taken = await put(join(page.server.home, ".pi/p4/prompts/review.md"), "The user's review.\n");
	const one = await page.server.host.get(OneThing, { kind: TemplatesKind.name }, context);
	// The seeded thing of the prompt templates kind.
	const thing = (await until(one.thing, (id) => id !== "", within("Pi's prompt templates", context))) as TemplatesId;
	return {
		page,
		path: made.path,
		thing,
		review,
		commit,
		taken,
		close: async () => {
			try {
				await page.close(context);
			} finally {
				await rm(work, { recursive: true, force: true });
			}
		},
	};
}

/** The address of `path` in the coding app with its piece `piece` (none: no piece). */
function address(path: readonly WorkspaceId[], piece: readonly string[] = []): string {
	return `/w/${path.join("/")}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=pi.coding.app`;
}

/** Clicks `selector` once its box stayed in place for three polls running (a row drawn later would move it). */
async function press(page: OpenedPage, selector: string): Promise<void> {
	const at = JSON.stringify(selector);
	await page.browser.wait(`(() => {
		const r = document.querySelector(${at})?.getBoundingClientRect();
		if (r === undefined) return false;
		const now = r.x + "," + r.y;
		const last = window.__pressed;
		window.__pressed = { now, same: last?.now === now ? last.same + 1 : 0 };
		return window.__pressed.same >= 3;
	})()`);
	await page.browser.evaluate("delete window.__pressed");
	await page.browser.click(selector);
}

/** Opens the Settings of the place at `depth` on `w`'s path, then Pi's prompt templates from its row there. */
async function openFromSettings(w: TemplatesWorld, depth: number): Promise<void> {
	await w.page.open(address(w.path.slice(0, depth + 1), ["~settings"]));
	await press(w.page, `[data-things-row="${w.thing}"]`);
	// A row opens the thing, or its sheet first, whose Open does.
	await w.page.browser.wait(
		`document.querySelector("[data-templates-note]") !== null || document.querySelector("[data-things-row-open]") !== null`,
	);
	if (await w.page.browser.evaluate<boolean>(`document.querySelector("[data-templates-note]") === null`))
		await press(w.page, `[data-things-row-open="${w.thing}"]`);
	await w.page.browser.wait(`document.querySelector("[data-templates-note]") !== null`);
}

/** The text of the row `selector` names, once it shows (visible), as its lines. */
async function rowLines(w: TemplatesWorld, selector: string): Promise<readonly string[]> {
	const at = JSON.stringify(selector);
	await w.page.browser.wait(
		`document.querySelector(${at})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
	return (await w.page.browser.evaluate<string>(`document.querySelector(${at}).textContent`)).split("\n");
}

/** The heading over the templates, once it shows. */
async function heading(w: TemplatesWorld): Promise<string> {
	await w.page.browser.wait(`document.querySelector("[data-templates-heading]") !== null`);
	return w.page.browser.evaluate<string>(`document.querySelector("[data-templates-heading]").textContent`);
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: TemplatesWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

describe("the prompt templates a place's Settings list", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`lists the session's templates under the switches: name, description, argument hint, file; then those left out (${form})`, async () => {
			const w = await templatesWorld(viewport);
			try {
				await openFromSettings(w, 2);
				assert.deepEqual(await rowLines(w, `[data-templates-template="review"]`), [
					"review",
					"Reviews code.",
					"Arguments: [focus]",
					w.review,
				]);
				assert.deepEqual(await rowLines(w, `[data-templates-template="commit"]`), [
					"commit",
					"Writes commits.",
					w.commit,
				]);
				assert.equal(await heading(w), "This session offers:");
				assert.deepEqual(await rowLines(w, `[data-templates-skipped="${w.taken}"]`), [
					w.taken,
					`Its name is taken by ${w.review}.`,
				]);
				const order = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-templates-template]")].map((row) => row.dataset.templatesTemplate)`,
				);
				assert.deepEqual(order, ["review", "commit"], "project templates first");
				await w.page.browser.screenshot(join(SHOTS, `prompt-templates-session-${form}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`lists the user's template of a name the project has too once the project switch is off (${form})`, async () => {
			const w = await templatesWorld(viewport);
			try {
				await openFromSettings(w, 2);
				await rowLines(w, `[data-templates-skipped="${w.taken}"]`);
				// Pi's thing is read only from the session: turned as server code.
				await (await w.page.server.host.get(TemplatesStore, {}, context)).set(
					{ thing: w.thing, switches: { project: false } },
					context,
				);
				await w.page.browser.wait(`document.querySelector("[data-templates-skipped]") === null`);
				assert.deepEqual(await rowLines(w, `[data-templates-template="review"]`), [
					"review",
					"The user's review.",
					w.taken,
				]);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`at Global, lists the home's templates and takes the user's out once their switch is turned off (${form})`, async () => {
			const w = await templatesWorld(viewport);
			try {
				await openFromSettings(w, 0);
				await rowLines(w, `[data-templates-template="commit"]`);
				assert.equal(await heading(w), "New sessions here offer:");
				await press(w.page, `[data-templates-switch="user"]`);
				assert.deepEqual(await rowLines(w, `[data-templates-state="none"]`), ["No prompt templates apply here."]);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`lists what new sessions offer at a project, where its defaults start them (${form})`, async () => {
			const w = await templatesWorld(viewport);
			try {
				await openFromSettings(w, 1);
				await rowLines(w, `[data-templates-template="review"]`);
				assert.equal(await heading(w), "New sessions here offer:");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}
});
