// The AGENTS.md files' Settings part in a browser (`agents-files-form.tsx`), in the coding app, at the phone's and the
// desktop's widths, Pi's AGENTS.md files opened from a place's Settings: from a session, the files the session's agent
// gets in one row under the switches, under "This session's agent gets:", one full path a line, in prompt order, each
// path whole and wrapped in the row (a long one too), the row as wide as the list; a switch turned off
// takes its files out of the row; with no file at all the part says no AGENTS.md files apply; with a nearer AGENTS.md
// files thing above the session, Pi's says that a nearer setting applies; from a project, the files new sessions there
// get, where its defaults start them; from Global, those of This device's home. The session works on This device in a
// folder of the case's own, the server's machine's home in a short folder of its own. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { press } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { AgentsFilesStore } from "../agents-files-store.ts";
import { type AgentsFilesId, AgentsFilesKind } from "../contract.ts";

/** A page on a Pi whose project's session works in `work`, a folder deep enough for a path longer than a phone's row. */
type FilesWorld = {
	readonly page: OpenedPage;
	/** Pi, the project, the session. */
	readonly path: readonly WorkspaceId[];
	/** Pi's AGENTS.md files. */
	readonly thing: AgentsFilesId;
	readonly global: string;
	readonly work: string;
	/** The case's folders: the working folder's and the home's. */
	readonly roots: readonly string[];
	close(): Promise<void>;
};

/**
 * The paths a files row lists in the case's folders. The walk from `/` also finds a file in a folder above them, outside
 * the case (`~/AGENTS.md` when the temporary folder or This device's home is under the home).
 */
function ownPaths(w: FilesWorld, text: string): readonly string[] {
	return text.split("\n").filter((path) => w.roots.some((root) => path.startsWith(`${root}${sep}`)));
}

/** `HOME` before the world, put back at its close. */
let homeBefore: string | undefined;

/** The world at `viewport`, signed in as the owner. */
async function filesWorld(viewport: Viewport): Promise<FilesWorld> {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "p4-agents-files-session-")));
	// A short home (`/tmp`, not the system's long temporary folder): its global file's path is narrower than a desktop's
	// row, as a real home's is, so a one-row list shows whether the row still takes the list's width.
	const home = await mkdtemp("/tmp/p4-home-");
	homeBefore = process.env.HOME;
	// The server's machine's global file is read with Node's `homedir()`, which reads `HOME` (the worker inherits it).
	process.env.HOME = home;
	await mkdir(join(home, ".pi/p4"), { recursive: true });
	const global = join(home, ".pi/p4/AGENTS.md");
	await writeFile(global, "Answer briefly.");
	const work = join(
		folder,
		"a-folder-with-a-rather-long-name-for-this-project-and-its-many-parts",
		"and-deeper-still",
	);
	await mkdir(work, { recursive: true });
	await writeFile(join(work, "AGENTS.md"), "Use npm.");
	const made = { path: [] as WorkspaceId[] };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					const pi = store.pi;
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					const machine = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					const make = (kind: KindName, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					const project = await make(Project.name, pi, "webshop", { folder: work });
					const session = await make(SessionWorkspace.name, project, "Fix", {
						location: { machine, folder: work },
					});
					made.path = [pi, project, session];
					const owner = (await machineOwner(server, ctx)).person;
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	const one = await page.server.host.get(OneThing, { kind: AgentsFilesKind.name }, context);
	// The seeded thing of the AGENTS.md files kind.
	const thing = (await until(one.thing, (id) => id !== "", within("Pi's AGENTS.md files", context))) as AgentsFilesId;
	return {
		page,
		path: made.path,
		thing,
		global,
		work,
		roots: [folder, home],
		close: async () => {
			try {
				await page.close(context);
			} finally {
				if (homeBefore === undefined) delete process.env.HOME;
				else process.env.HOME = homeBefore;
				await rm(folder, { recursive: true, force: true });
				await rm(home, { recursive: true, force: true });
			}
		},
	};
}

/** Opens the Settings of the place at `depth` on `w`'s path, then Pi's AGENTS.md files from its row there. */
async function openFromSettings(w: FilesWorld, depth: number): Promise<void> {
	await w.page.open(address(w.path.slice(0, depth + 1), ["~settings"]));
	const row = `[data-things-row="${w.thing}"]`;
	await press({ page: w.page }, row);
	// A row opens the thing, or its sheet first, whose Open does.
	await w.page.browser.wait(
		`document.querySelector("[data-agents-files-note]") !== null || document.querySelector("[data-things-row-open]") !== null`,
	);
	if (await w.page.browser.evaluate<boolean>(`document.querySelector("[data-agents-files-note]") === null`))
		await press({ page: w.page }, `[data-things-row-open="${w.thing}"]`);
	await w.page.browser.wait(`document.querySelector("[data-agents-files-note]") !== null`);
}

/** How the files' row sits: its text and its box. */
type FilesRow = {
	readonly text: string;
	readonly visible: boolean;
	readonly overflowsAcross: boolean;
	readonly cutBelow: boolean;
	readonly fitsRow: boolean;
	readonly lines: number;
	/** How much narrower the row is than the switches' list, in pixels (0: as wide). */
	readonly short: number;
	/** Whether it comes after the last switch. */
	readonly underSwitches: boolean;
};

/** The files' row as it sits now. */
function filesRow(w: FilesWorld): Promise<FilesRow> {
	return w.page.browser.evaluate<FilesRow>(`(() => {
		const row = document.querySelector("[data-agents-files-files]");
		const text = row.querySelector("span");
		const switches = document.querySelectorAll("[data-agents-files-switch]");
		const last = switches[switches.length - 1];
		const list = last.closest("ul");
		return {
			text: text.textContent,
			visible: text.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
			overflowsAcross: text.scrollWidth > text.clientWidth,
			cutBelow: text.scrollHeight > text.clientHeight,
			fitsRow: text.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5,
			lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
			short: Math.round(list.getBoundingClientRect().width - row.getBoundingClientRect().width),
			underSwitches: row.getBoundingClientRect().top >= last.getBoundingClientRect().bottom,
		};
	})()`);
}

/** Waits until the files' row lists `path`. */
function lists(w: FilesWorld, path: string): Promise<void> {
	return w.page.browser.wait(
		`document.querySelector("[data-agents-files-files]")?.textContent.split("\\n").includes(${JSON.stringify(path)}) === true`,
	);
}

/** The one line the part shows instead of the files (`state` its `data-agents-files-state`), once it shows: its text. */
async function line(w: FilesWorld, state: string): Promise<string> {
	const selector = `[data-agents-files-state="${state}"]`;
	await shows(w, selector);
	return w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** The heading over the files' row, once it shows. */
async function heading(w: FilesWorld): Promise<string> {
	await shows(w, "[data-agents-files-heading]");
	return w.page.browser.evaluate<string>(`document.querySelector("[data-agents-files-heading]").textContent`);
}

/** Waits until `selector` shows. */
function shows(w: FilesWorld, selector: string): Promise<void> {
	return w.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: FilesWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

describe("the AGENTS.md files a place's Settings list", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`lists the files in one row under the switches, in prompt order, each path whole (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				await openFromSettings(w, 2);
				const workFile = join(w.work, "AGENTS.md");
				await lists(w, workFile);
				const row = await filesRow(w);
				const paths = ownPaths(w, row.text);
				assert.equal(paths[0], w.global, "the global file first");
				assert.equal(paths.at(-1), workFile, "the working folder's file last");
				assert.equal(await heading(w), "This session's agent gets:", "the session's heading");
				assert.equal(row.underSwitches, true, "the row under the switches");
				assert.equal(row.visible, true, "the row visible");
				assert.equal(row.fitsRow, true, "the paths inside the row");
				assert.equal(row.overflowsAcross, false, "no path cut sideways");
				assert.equal(row.cutBelow, false, "no path cut below");
				assert.equal(row.short, 0, "the row as wide as the list");
				if (viewport.phone) assert.ok(row.lines > paths.length, "the long path wraps on a phone");
				await w.page.browser.screenshot(join(SHOTS, `prompt-agents-files-session-${form}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`leaves a switch's files out of the row when it is off (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				const files = await w.page.server.host.get(AgentsFilesStore, {}, context);
				await files.set({ thing: w.thing, switches: { workingFolder: false } }, context);
				await openFromSettings(w, 2);
				await lists(w, w.global);
				const paths = ownPaths(w, (await filesRow(w)).text);
				assert.ok(!paths.includes(join(w.work, "AGENTS.md")), "the working folder's file gone with its switch");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`says no AGENTS.md files apply where none is found (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				await rm(w.global);
				const files = await w.page.server.host.get(AgentsFilesStore, {}, context);
				await files.set({ thing: w.thing, switches: { workingFolder: false } }, context);
				await openFromSettings(w, 2);
				assert.equal(await line(w, "none"), "No AGENTS.md files apply here.", "the none line");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`says a nearer setting applies when one above the session overrides Pi's (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				await w.page.server.host.root(async (ctx) => {
					const owner = await machineOwner(w.page.server, ctx);
					await makeThing(
						await ctx.get(Things, {}),
						AgentsFilesKind,
						{
							workspace: w.path[1]!,
							name: "Project's AGENTS.md files",
							input: {},
							by: { kind: "person", person: owner.person },
						},
						ctx,
					);
				}, context);
				// Overridden at the project, Pi's isn't listed in the session's Settings any more: its face by address.
				await w.page.open(`/w/${w.path.slice(0, 3).join("/")}/t/${w.thing}/settings`);
				await w.page.browser.wait(`document.querySelector("[data-agents-files-note]") !== null`);
				assert.equal(
					await line(w, "other"),
					"A nearer AGENTS.md files setting applies here.",
					"the nearer setting's line",
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				await openFromSettings(w, 1);
				const workFile = join(w.work, "AGENTS.md");
				await lists(w, workFile);
				assert.deepEqual(ownPaths(w, (await filesRow(w)).text), [w.global, workFile], "the files");
				assert.equal(await heading(w), "New sessions here get:", "the new sessions' heading");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`lists what new sessions get at Global, in This device's home (${form})`, async () => {
			const w = await filesWorld(viewport);
			try {
				await openFromSettings(w, 0);
				await lists(w, w.global);
				assert.deepEqual(ownPaths(w, (await filesRow(w)).text), [w.global], "the global file only");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}
});
