// The Terminals pane's page tests' world (test code): a page on a session whose location is a folder of the case's own
// on This device (its terminals plain `/bin/sh`), read by the owner (or a guest of the session, `as: "guest"`, whose
// access to This device a case sets, with terminals the owner opens and the agents type into), with the server
// restarted under it (the page signed in again on the next server's origin: a restart listens on a new port) or a copy
// of the plugin to edit and apply; another person's browser on the same session at a role of the case's; and the
// helpers the pane's cases share (the pane's piece, typing into the shown terminal, what its screen shows, the attach
// sockets opened).

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PersonId,
	type SessionId,
	SIGN_IN_STORAGE,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineAccess, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Browser,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	type TestServer,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { recordHistory } from "../../../test/page-tools.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";
import type { TerminalId } from "../contract.ts";
import { type TerminalSize, Terminals, TerminalTools } from "../own.ts";
import { closeTerminalTest } from "./kept-terminals.ts";

/**
 * The Terminals pane's part (`TerminalsPane.part`, `contract.web.ts`), spelled out: that module reaches `/v1/web`,
 * which Node can't load outside a page.
 */
export const PANE = "pi.terminals.pane";

/** A page on a session working in `dir`, a folder of the case's own. */
export type TerminalsWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly session: SessionId;
	/** This device, where the session works. */
	readonly device: MachineId;
	readonly dir: string;
	/** The server now (the next one after a restart). */
	server(): TestServer;
	/** Opens `path` of the server's page now. */
	open(path: string): Promise<void>;
	/** Restarts the server on its data directory; the page signs in on the next one's origin (open a path then). */
	restart(): Promise<void>;
	/** Edits the plugin's copy (`copy: true` only): `file` through `edit`, then applies it once the edit is seen. */
	apply(file: string, edit: (text: string) => string): Promise<void>;
	/**
	 * Gives the page's person access `level` to This device in the session: Use as its Editor, Read as its Participant,
	 * none as its Participant taken out of This device (a None row on it).
	 */
	access(level: MachineAccess): Promise<void>;
	/** Opens a terminal in the session's folder as the owner, at `size`: its id. */
	openAsOwner(size: TerminalSize): Promise<TerminalId>;
	/** Types `line` into `terminal` as the session's agents, then Enter. */
	typeAsAgents(terminal: TerminalId, line: string): Promise<void>;
	close(): Promise<void>;
};

/**
 * How the world's server takes the plugin (the built-in one, or a copy the case edits: `copy`), and who reads the page:
 * the owner, or Ben, a guest of the session (`guest`: Participant there, Read on This device until `access` changes it).
 */
export type WorldOptions = { readonly copy?: boolean; readonly as?: "owner" | "guest" };

/** The terminals plugin's folder. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** The world at `viewport`, its page recording history. */
export async function terminalsWorld(viewport: Viewport, options: WorldOptions = {}): Promise<TerminalsWorld> {
	// The terminals' shell, read by the server's daemon: a plain `sh` without startup files, so no startup job is in
	// front of the shell when a case closes a terminal (a busy close would ask first), whatever the person's shell is.
	process.env.SHELL = "/bin/sh";
	process.env.ENV = "";
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-terminals-pane-")));
	// The copy replaces the built-in in a shipped root so it can keep its pi.terminals name.
	const copy = options.copy === true ? join(dir, "copy", "terminals") : undefined;
	if (copy !== undefined)
		await cp(PLUGIN, copy, {
			recursive: true,
			filter: (source) => relative(PLUGIN, source).split(sep)[0] !== "test",
		});
	// Not made yet: the ids before the rows are made.
	const made = { path: [] as WorkspaceId[], session: ids.session(""), device: "" as MachineId };
	let owner = ids.person("");
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			...(copy === undefined ? {} : { shipped: [copy], leaveOut: ["terminals"] }),
			ownServer: "its terminals outlive the server, and the case closes them once it stopped",
			viewport,
			as: async (server, ctx) => {
				const anna = await server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					const pi = store.pi;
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
					const project = await make(Project.name, pi, "webshop", { folder: dir });
					const location = { machine: device, folder: dir };
					made.session = sessionOf(
						await make(SessionWorkspace.name, project, "Deploy fix", { location: { kind: "folder", location } }),
					);
					made.path = [pi, project, made.session];
					made.device = device;
					owner = (await machineOwner(server, ctx)).person;
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx);
				if (options.as !== "guest") return anna;
				return person(server, { name: "Ben", in: [made.session], role: "participant" }, ctx);
			},
		},
		context,
	);
	await recordHistory(page);
	let server = page.server;
	let origin = page.origin;
	return {
		page,
		...made,
		dir,
		server: () => server,
		open: (path) => page.browser.open(`${origin}${path}`),
		restart: async () => {
			server = await server.restart(context);
			origin = `http://127.0.0.1:${server.port}`;
			await signIn(server, page.browser, page.as);
		},
		apply: async (file, edit) => {
			if (copy === undefined) throw new Error("terminals world: no copy to apply");
			const path = join(copy, file);
			await writeFile(path, edit(await readFile(path, "utf8")));
			await until(server.plugins, (state) => state.dirty.length > 0, within("the edit seen", context));
			const applied = await server.apply(context);
			const failed = applied.steps.flatMap((step) => step.hosts.filter((host) => host.kind === "failed"));
			assert.deepEqual([applied.stopped, failed], [undefined, []], "the apply rolled out everywhere");
		},
		access: (level) =>
			server.host.root(async (ctx) => {
				const store = await thingsStore(server.host, ctx);
				const party = { kind: "person", person: page.as.person } as const;
				const role = level === "use" ? "editor" : "participant";
				await store.setRole({ workspace: made.session, party, role, source: BY, by: BY }, ctx);
				const out = { workspace: made.path[0]!, thing: made.device, party };
				if (level === "none") await store.setRole({ ...out, role: "none", source: BY, by: BY }, ctx);
				else await store.unsetRole(out, ctx);
			}, context),
		openAsOwner: async (size) => {
			const opened = await server.host.root(
				async (ctx) => {
					const terminals = await ctx.get(Terminals, { session: made.session });
					return terminals.open({ at: { machine: made.device, folder: dir as FolderPath }, size }, ctx);
				},
				context,
				{ principal: { kind: "person", person: owner, name: "Anna" } },
			);
			return opened.terminal;
		},
		typeAsAgents: async (terminal, line) => {
			await server.host.root(
				async (ctx) =>
					(await ctx.get(TerminalTools, { session: made.session })).send(
						{ key: `type-${line}`, target: { kind: "terminal", terminal }, keys: [line, "Enter"] },
						ctx,
					),
				context,
				{ principal: { kind: "worker", session: made.session } },
			);
		},
		close: async () => {
			try {
				// After a restart the page still owns the original server, not its successor.
				const resources = server === page.server ? [page] : [page, server];
				await closeTerminalTest(made.path[0]!, ...resources);
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		},
	};
}

/**
 * Another person's browser at `viewport`, signed in on the world's server, given `role` in its session (an Editor uses
 * This device there, a Viewer watches its terminals). The case closes it.
 */
export async function otherBrowser(
	w: TerminalsWorld,
	name: string,
	role: "editor" | "viewer",
	viewport: Viewport,
): Promise<Browser> {
	const server = w.server();
	const who = await person(server, { name, in: [w.path[2]!], role }, context);
	const browser = await Browser.start();
	try {
		await browser.size(viewport);
		await signIn(server, browser, who);
		return browser;
	} catch (error) {
		await browser.close();
		throw error;
	}
}

/** Signs `browser` in as `who` on `server`'s origin, as `openPage` signs in. */
async function signIn(
	server: TestServer,
	browser: Browser,
	who: { readonly person: PersonId; readonly name: string },
): Promise<void> {
	const { person, name } = who;
	const { token } = await server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "browser test", kind: "browser" },
				ctx,
			),
		context,
	);
	// Storage is the origin's: one document of the origin keeps the token, then every page there signs in with it.
	await browser.open(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`);
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
}

/** The pane's piece showing `terminal` (none: the pane's start). */
export const piece = (terminal?: string) => (terminal === undefined ? ["~side", PANE] : ["~side", PANE, terminal]);

/** Waits until the pane shows a live terminal other than `before` (none: any); answers its id. */
export async function shownLive(w: TerminalsWorld, before?: string): Promise<string> {
	const live = `[data-terminal-state="connected"]${before === undefined ? "" : `:not([data-terminal="${before}"])`}`;
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(live)}) !== null`);
	return w.page.browser.evaluate<string>(`document.querySelector("[data-terminal]").dataset.terminal`);
}

/** Waits until the pane shows terminal `terminal`, live. */
export function showing(w: TerminalsWorld, terminal: string): Promise<void> {
	return w.page.browser.wait(
		`document.querySelector(${JSON.stringify(`[data-terminal="${terminal}"][data-terminal-state="connected"]`)}) !== null`,
	);
}

/** Types `text` into the shown terminal (as an input method inserts it), then Enter. */
export async function typeLine(w: TerminalsWorld, text: string): Promise<void> {
	await w.page.browser.click("[data-terminal-screen]");
	await w.page.browser.wait(`document.activeElement?.matches("[data-terminal-input]") === true`);
	await w.page.browser.call("Input.insertText", { text });
	await w.page.browser.enter();
}

/** Waits until the shown terminal's screen holds `text`. */
export function screenShows(w: TerminalsWorld, text: string): Promise<void> {
	return w.page.browser.wait(
		`document.querySelector("[data-terminal-screen]")?.textContent.includes(${JSON.stringify(text)}) === true`,
	);
}

/**
 * Counts, from now on, the page's attach sockets that open (`window.attachOpened`): the global `WebSocket` wrapped,
 * which the terminal's socket client makes each attempt's socket with. A socket made before stays uncounted.
 */
export function countAttachOpens(w: TerminalsWorld): Promise<void> {
	return w.page.browser.evaluate(`(() => {
		window.attachOpened = 0;
		const Native = WebSocket;
		window.WebSocket = class extends Native {
			constructor(url, protocols) {
				super(url, protocols);
				if (String(url).includes("/x/pi.terminals/attach/")) this.addEventListener("open", () => window.attachOpened++);
			}
		};
	})()`);
}

/** The terminal's screen, which a screenshot waits for by default. */
const SCREEN = "[data-terminal-screen]";

/**
 * Screenshots of the session's page as it is, dark (`<name>.png`) and light (`<name>-light.png`), in `SHOTS`, once the
 * conversation beside the pane loaded (no placeholders) and `drawn` (the terminal's screen, else an open menu or the
 * empty pane) is in sight.
 */
export async function shots(w: TerminalsWorld, name: string, drawn = SCREEN): Promise<void> {
	await transcriptLoaded(w);
	await pageShots(w, name, drawn);
}

/** Screenshots of any page as it is (see `shots`), once `drawn` is in sight. */
export async function pageShots(w: TerminalsWorld, name: string, drawn: string): Promise<void> {
	for (const scheme of ["dark", "light"] as const) {
		await inScheme(w, scheme, drawn);
		await w.page.browser.screenshot(join(SHOTS, scheme === "dark" ? `${name}.png` : `${name}-light.png`));
	}
}

/** Waits until the conversation beside the pane loaded: no placeholders in a screenshot. */
export function transcriptLoaded(w: TerminalsWorld): Promise<void> {
	return w.page.browser.wait(
		`document.querySelector("[data-transcript]") !== null && document.querySelector("[data-transcript-loading]") === null`,
	);
}

/**
 * Puts the page in `scheme`: the device's scheme emulated (the page follows it: no theme of the person's is set), once
 * Elanor's colour transitions ended and `drawn` (the terminal's screen unless named) is settled in sight.
 */
export async function inScheme(w: TerminalsWorld, scheme: "light" | "dark", drawn = SCREEN): Promise<void> {
	await w.page.browser.colorScheme(scheme);
	await w.page.browser.wait(`matchMedia("(prefers-color-scheme: ${scheme})").matches`);
	await w.page.browser.wait(`document.getAnimations().every((each) => !(each instanceof CSSTransition))`);
	await w.page.browser.settled(drawn);
}

/** Ends a case: nothing failed on the page or the server. */
export function noErrors(w: TerminalsWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.server().errors, []);
}
