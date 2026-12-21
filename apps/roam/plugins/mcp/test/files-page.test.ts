// The MCP files' Settings part seen from a session (`files-settings.tsx`) in a browser, in the coding app: opened from
// the session's Settings, Pi's MCP files show their two switches (the machine's file on, the project's off) and below
// them the session's folder with the machine's file's server, its status line Connected with its tool, a press opening
// its sheet with the tool it lists; an entry the file left out (a server by URL naming a credential of its own) is a
// warning "Not loaded", a press expanding its reason and path in place; a server by URL asking for a sign-in says so,
// its sheet showing its address and Sign in; an unread project file says its switch is off; a server whose program fails
// shows Can't connect, and its sheet the program's error output in the details. The servers and the entry left out are
// seen on a phone (the folder wraps, the status fits its row, the sheet's Back); the failing program and the project's
// file once. While the session's worker isn't running, the part says so and starts none; once the worker runs, the
// servers show. The part open keeps no worker up: once nothing else holds it, the worker stops and the part says so;
// both at the phone's and the desktop's widths. Opened from a project's Settings it shows only the note and the
// switches: page stand-ins' (`files-settings.test.tsx`, ERNDL-1768). The session works on This device in a folder of
// the case's own, the machine's home in a short folder of its own with its `mcp.json`; its worker is started first
// unless a case says otherwise. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionStart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
} from "@earendil-works/pi-roam/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { press } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { oauthMcp } from "./oauth-server.ts";

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

/** A page on a Pi whose project's session works in `work`, the machine's `mcp.json` giving `servers`. */
type FilesWorld = {
	readonly page: OpenedPage;
	/** Pi, the project, the session. */
	readonly path: readonly WorkspaceId[];
	/** Pi's MCP files. */
	readonly thing: McpFilesId;
	readonly work: string;
	/** Starts the session's worker, as the start pass does, and keeps it running until `stop` or the world's close. */
	start(): Promise<void>;
	/** Lets go of the start's hold: nothing of the world keeps the worker up any more. */
	stop(): void;
	/** Whether the session's worker runs now. */
	running(): Promise<boolean>;
	close(): Promise<void>;
};

/** `HOME` before the world, put back at its close. */
let homeBefore: string | undefined;

/**
 * The world at `viewport` with the machine's file giving `servers`, signed in as the owner; the session's worker started
 * unless `started` is false.
 */
async function filesWorld(
	viewport: Viewport,
	servers: Record<string, object>,
	{ started = true }: { readonly started?: boolean } = {},
): Promise<FilesWorld> {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-files-page-")));
	const home = await mkdtemp("/tmp/pi-roam-home-");
	homeBefore = process.env.HOME;
	// This device resolves `~` with the home of the process (the worker inherits it).
	process.env.HOME = home;
	await mkdir(join(home, ".config/pi"), { recursive: true });
	await writeFile(join(home, ".config/pi/mcp.json"), JSON.stringify({ mcpServers: servers }));
	const work = join(folder, "work");
	await mkdir(work, { recursive: true });
	const made = { path: [] as WorkspaceId[] };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, ctx);
					const { pi } = store;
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
						location: { kind: "folder", location: { machine, folder: work } },
					});
					made.path = [pi, project, session];
					const owner = (await machineOwner(server, ctx)).person;
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	const one = await page.server.host.get(OneThing, { kind: McpFilesKind.name }, context);
	// The seeded thing of the MCP files kind.
	const thing = (await until(one.thing, (id) => id !== "", within("Pi's MCP files", context))) as McpFilesId;
	const session = sessionOf(made.path[2]!);
	let worker: { release(): void } | undefined;
	const world: FilesWorld = {
		page,
		path: made.path,
		thing,
		work,
		start: async () => {
			worker ??= await page.server.host.get(SessionStart, { session }, context);
		},
		stop: () => {
			worker?.release();
			worker = undefined;
		},
		running: async () =>
			(await page.server.host.registry(ServerRuntime, context)).value.currentWorker(session) !== undefined,
		close: async () => {
			try {
				world.stop();
				await page.close(context);
			} finally {
				if (homeBefore === undefined) delete process.env.HOME;
				else process.env.HOME = homeBefore;
				await rm(folder, { recursive: true, force: true });
				await rm(home, { recursive: true, force: true });
			}
		},
	};
	if (started) await world.start();
	return world;
}

/** The fake server's entry, run by `node` with `more` arguments. */
function fake(more: readonly string[] = []): object {
	return { command: process.execPath, args: [PROGRAM, ...more] };
}

/** Opens the Settings of the place at `depth` on `w`'s path, then Pi's MCP files from its row there. */
async function openFromSettings(w: FilesWorld, depth: number): Promise<void> {
	await w.page.open(address(w.path.slice(0, depth + 1), ["~settings"]));
	const row = `[data-things-row="${w.thing}"]`;
	await press({ page: w.page }, row);
	// A row opens the thing's Settings face.
	await w.page.browser.wait(`document.querySelector("[data-mcp-files-note]") !== null`);
}

/** Waits until `selector` shows. */
function shows(w: FilesWorld, selector: string): Promise<void> {
	return w.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** The text of `selector`'s element. */
function textOf(w: FilesWorld, selector: string): Promise<string> {
	return w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: FilesWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

describe("the MCP files seen from a session", { skip: BROWSER_SKIP }, () => {
	it("shows the switches, the folder's servers with their status, and an entry left out (phone)", async () => {
		const w = await filesWorld(PHONE, {
			fake: fake(),
			web: { url: "https://example.com/mcp", headers: { Authorization: "Bearer x" } },
		});
		try {
			await openFromSettings(w, 2);
			assert.equal(
				await w.page.browser.evaluate<string>(
					`[...document.querySelectorAll("[data-mcp-files-switch]")].map((s) => s.getAttribute("data-mcp-files-switch") + ":" + s.getAttribute("aria-checked")).join()`,
				),
				"machineFile:true,projectFile:false",
			);
			await shows(w, `[data-mcp-files-place="${w.work}"]`);
			assert.equal(await textOf(w, "h4[data-mcp-files-folder]"), w.work);
			const row = '[data-mcp-file-server="fake"]';
			await shows(w, `${row} [data-mcp-status="connected"]`);
			assert.match(await textOf(w, row), /Connected · 1 tool/);
			const refused = '[data-mcp-file-refused="web"]';
			assert.match(await textOf(w, refused), /web.*Not loaded/);
			assert.equal(
				await w.page.browser.evaluate<boolean>(
					`document.querySelector('[data-mcp-files-folder]').scrollWidth <= document.querySelector('[data-mcp-files-folder]').clientWidth && document.querySelector('${row} [data-mcp-status]').getBoundingClientRect().right <= document.querySelector('${row}').getBoundingClientRect().right + 0.5`,
				),
				true,
				"the folder wraps, the status fits its row",
			);
			await w.page.browser.screenshot(join(SHOTS, "mcp-files-session-phone.png"));
			await press({ page: w.page }, row);
			await shows(w, '[data-mcp-tool="echo"]');
			await shows(w, "[data-things-row-sheet] [data-things-drawer-handle]");
			await w.page.browser.settled('[data-mcp-tool="echo"]');
			await w.page.browser.screenshot(join(SHOTS, "mcp-files-session-server-phone.png"));
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector('[data-things-row-sheet]') === null`);
			await press({ page: w.page }, refused);
			await shows(w, "[data-mcp-file-reason]");
			assert.match(
				await textOf(w, "[data-mcp-file-reason]"),
				/"headers" is refused: a file doesn't choose where a credential goes/,
			);
			await w.page.browser.wait(
				`document.querySelector('[data-mcp-status="notLoaded"]').getAnimations({ subtree: true }).length === 0`,
			);
			await w.page.browser.evaluate(
				`document.querySelector('[data-mcp-file-path]').scrollIntoView({block:'nearest'})`,
			);
			await w.page.browser.settled("[data-mcp-file-path]");
			assert.match(await textOf(w, "[data-mcp-file-path]"), /\.config\/pi\/mcp\.json$/);
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector('${refused}').getAttribute('aria-expanded') === 'true' &&
					 document.querySelector('[data-mcp-files-place] [data-mcp-file-reason]').checkVisibility() &&
					 document.querySelector('[data-mcp-file-path]').scrollWidth <= document.querySelector('[data-mcp-file-path]').clientWidth`,
				),
				true,
				"expanded beside the list with the path fitting the notice",
			);
			await w.page.browser.screenshot(join(SHOTS, "mcp-files-session-refused-phone.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows a server whose program fails, with its error output in the details", async () => {
		const w = await filesWorld(DESKTOP, { broken: fake(["--fail"]) });
		try {
			await openFromSettings(w, 2);
			const row = '[data-mcp-file-server="broken"]';
			await shows(w, `${row} [data-mcp-status="failed"]`);
			await press({ page: w.page }, row);
			await press({ page: w.page }, "[data-mcp-details-toggle]");
			await shows(w, "[data-mcp-details]");
			assert.match(await textOf(w, "[data-mcp-details]"), /fake: no configuration/);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows a server by URL asking for a sign-in, its sheet with its address and Sign in", async () => {
		const oauth = await oauthMcp();
		const w = await filesWorld(DESKTOP, { secure: { url: oauth.url } });
		try {
			await openFromSettings(w, 2);
			const row = '[data-mcp-file-server="secure"]';
			await shows(w, `${row} [data-mcp-status="signIn"]`);
			await press({ page: w.page }, row);
			await shows(w, '[data-mcp-sign-in="ask"]');
			assert.equal(await textOf(w, "[data-mcp-file-url]"), oauth.url);
			assert.ok(
				await w.page.browser.evaluate(`document.querySelector("[data-mcp-problem]") === null`),
				"the normal sign-in requirement has no error notice",
			);
			await w.page.browser.screenshot(join(SHOTS, "mcp-files-session-sign-in-desktop.png"));
			noErrors(w);
		} finally {
			await w.close();
			await oauth.close();
		}
	});

	it("says the project's file is there but unread while its switch is off", async () => {
		const w = await filesWorld(DESKTOP, { fake: fake() });
		try {
			await mkdir(join(w.work, ".pi"));
			await writeFile(join(w.work, ".pi/mcp.json"), JSON.stringify({ mcpServers: { local: fake() } }));
			await openFromSettings(w, 2);
			await shows(w, '[data-mcp-file-off="project"]');
			assert.match(
				await textOf(w, '[data-mcp-file-off="project"]'),
				/\.pi\/mcp\.json is there but isn't read here: turn on “The project's file”/,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`says the session isn't running and starts no worker, then shows the servers once it runs (${form})`, async () => {
			const w = await filesWorld(viewport, { fake: fake() }, { started: false });
			try {
				await openFromSettings(w, 2);
				await shows(w, '[data-mcp-files-state="filesStopped"]');
				assert.match(await textOf(w, '[data-mcp-files-state="filesStopped"]'), /The session isn't running/);
				assert.equal(await w.running(), false, "showing the part started no worker");
				await w.start();
				await shows(w, '[data-mcp-file-server="fake"] [data-mcp-status="connected"]');
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`keeps no worker up while open: once nothing else holds it, it stops and the part says so (${form})`, async () => {
			const w = await filesWorld(viewport, { fake: fake() });
			try {
				await openFromSettings(w, 2);
				await shows(w, '[data-mcp-file-server="fake"] [data-mcp-status="connected"]');
				w.stop();
				// The worker's idle stop (300 ms under `testServer`) with the part still open.
				await shows(w, '[data-mcp-files-state="filesStopped"]');
				assert.equal(await w.running(), false, "the open part kept no worker up");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}
});
