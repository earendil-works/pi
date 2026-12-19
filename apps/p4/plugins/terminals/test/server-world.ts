// The server tests' world (test code): p4's real server with a project and a session working in a folder of the
// case's own on This device, the owner and other people, `Terminals` held as one of them, the attach socket opened as a
// browser opens it, and the end of every kept terminal the case left on this machine (they outlive the server). The
// shells are `/bin/sh`: a prompt the cases can wait for. A file whose cases share one server (`terminalsServer`)
// gives each case a session of its own there (`sessionOn`), ended by `leave`, the server by `closeServer`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type P4Principal,
	type Reference,
	type SessionId,
	type SignInId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, MachineProfiles, type TerminalProfile, ThisDevice } from "@earendil-works/p4/v1/environments";
import { type ApplyResult, OneThing, WebSocket } from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, owner, person, type TestServer, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { type TerminalPlace, Terminals, TerminalTools } from "../own.ts";
import { closeTerminalTest, keptOf } from "./kept-terminals.ts";

/** A server with a session working in `dir` on This device. */
export type World = {
	server: TestServer;
	/** The copy of the built-in plugins the server runs, when it runs one (`world({ copy: true })`). */
	readonly copy: string | undefined;
	readonly pi: WorkspaceId;
	readonly project: WorkspaceId;
	readonly session: SessionId;
	readonly device: MachineId;
	readonly dir: string;
	readonly owner: Person;
};

/** The shell every terminal of the tests runs: a prompt (`$ `) the cases wait for. */
const SHELL = "/bin/sh";

/**
 * A server, its session at a folder of the case's own; the daemon's shells are `/bin/sh`. With `copy`, the server runs
 * a copy of the built-in plugins, which `reloadPlugin` edits and applies.
 */
export async function world(options: { readonly copy?: boolean } = {}): Promise<World> {
	const dir = await caseFolder();
	const copy = options.copy === true ? join(dir, "built-in") : undefined;
	if (copy !== undefined) await cp(PLUGINS, copy, { recursive: true });
	return sessionOn(await terminalsServer(copy), { dir, copy });
}

/** A server whose daemon's shells are `/bin/sh`, on the copy of the built-in plugins at `copy` if given. */
export function terminalsServer(copy?: string): Promise<TestServer> {
	process.env.SHELL = SHELL;
	process.env.ENV = "";
	return testServer(copy === undefined ? {} : { builtIn: copy }, context);
}

/** A new folder of a case's own, resolved. */
async function caseFolder(): Promise<string> {
	return realpath(await mkdtemp(join(tmpdir(), "p4-terminals-")));
}

/**
 * A project and a session on `server` working in a folder of their own on This device: `at.dir`, else a new one; `at.copy`
 * the copy of the built-in plugins `server` runs, if it runs one.
 */
export async function sessionOn(
	server: TestServer,
	at: { readonly dir?: string; readonly copy?: string | undefined } = {},
): Promise<World> {
	const dir = at.dir ?? (await caseFolder());
	const copy = at.copy;
	const made = await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		const pi = things.pi;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const make = (kind: string, workspace: WorkspaceId, name: string, input: object) =>
			things.makeWorkspace({ kind: kind as typeof Project.name, workspace, name, input, by: BY }, ctx);
		const project = await make(Project.name, pi, "webshop", { folder: dir });
		const location = { machine: device, folder: dir };
		const session = sessionOf(
			await make(SessionWorkspace.name, project, "Deploy fix", { location: { kind: "folder", location } }),
		);
		return { pi, project, session, device };
	}, context);
	return { server, copy, ...made, dir, owner: await owner(server, context) };
}

/** The built-in plugins' folder. */
const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));

/** Edits the terminals plugin's server facet in `w`'s copy so its script changes, and applies it: what it did. */
export async function reloadPlugin(w: World): Promise<ApplyResult> {
	assert.ok(w.copy !== undefined, "a world on a copy of the built-in plugins");
	const file = join(w.copy, "terminals", "server.ts");
	// A new export each time: a second one of the same name would not build.
	await writeFile(file, `${await readFile(file, "utf8")}\nexport const RELOADED_${Date.now()} = 1;\n`);
	await until(
		w.server.plugins,
		(marks) => marks.dirty.includes(ids.pluginPath("terminals")),
		within("the watcher's marks", context),
	);
	return w.server.apply(context);
}

/**
 * Ends `w`: nothing reported in the background, every kept terminal its Pi left on this machine killed, the server
 * closed, its folder removed.
 */
export async function done(w: World): Promise<void> {
	try {
		await closeTerminalTest(w.pi, w.server);
		assert.deepEqual(w.server.errors, []);
	} finally {
		await rm(w.dir, { recursive: true, force: true });
	}
}

/**
 * Ends a case on a server its file's cases share: nothing reported in the background so far, its folder removed. Its
 * terminals run on until the server's end (`closeServer`).
 */
export async function leave(w: World): Promise<void> {
	try {
		assert.deepEqual(w.server.errors, []);
	} finally {
		await rm(w.dir, { recursive: true, force: true });
	}
}

/** Ends a server its file's cases shared: every kept terminal its Pi left on this machine killed, nothing reported. */
export async function closeServer(server: TestServer): Promise<void> {
	const { pi } = await thingsStore(server.host, context);
	await closeTerminalTest(pi, server);
	assert.deepEqual(server.errors, []);
}

/** The kept terminals of `w`'s session (on a shared server, the other cases' run beside them in the Pi's scope). */
export async function keptIn(w: World): Promise<Awaited<ReturnType<typeof keptOf>>> {
	const ofSession = (tag: unknown) =>
		(tag as { readonly owner?: { readonly session?: string } } | null)?.owner?.session === w.session;
	return (await keptOf(w.pi)).filter(({ tag }) => ofSession(tag));
}

/** A person put into the project, Editor there (Use on Pi's This device, as a project's Editor has it). */
export function someone(w: World, name: string): Promise<Person> {
	return person(w.server, { name, in: [w.project] }, context);
}

/**
 * Makes `who` Participant of the session (Use on This device there), or Viewer (Read only: the machine rule refuses
 * them).
 */
export async function use(w: World, who: Person, gives: boolean): Promise<void> {
	await w.server.host.root(async (ctx) => {
		const things = await thingsStore(w.server.host, ctx);
		const party = { kind: "person", person: who.person } as const;
		const role = gives ? "participant" : "viewer";
		await things.setRole({ workspace: w.session, party, role, source: BY, by: BY }, ctx);
	}, context);
}

/** Runs `fn` with `Terminals` of `w`'s session held as `who` on the server. */
export function as<T>(
	w: World,
	who: P4Principal,
	fn: (terminals: Reference<typeof Terminals>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(async (ctx) => fn(await ctx.get(Terminals, { session: w.session }), ctx), context, {
		principal: who,
	});
}

/** Runs `fn` with `TerminalTools` of `w`'s session held as the session's own worker (its agents). */
export function asAgents<T>(
	w: World,
	fn: (tools: Reference<typeof TerminalTools>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(async (ctx) => fn(await ctx.get(TerminalTools, { session: w.session }), ctx), context, {
		principal: { kind: "worker", session: w.session },
	});
}

/** Runs `fn` with `MachineProfiles` of This device as reached from `w`'s session, held as `who` on the server. */
export function onProfiles<T>(
	w: World,
	who: P4Principal,
	fn: (profiles: Reference<typeof MachineProfiles>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(
		async (ctx) => fn(await ctx.get(MachineProfiles, { workspace: w.session, machine: w.device }), ctx),
		context,
		{ principal: who },
	);
}

/**
 * This device's terminal profile of shell `name` (`sh`, `bash`), as its daemon lists it: named so, or so with its folder
 * where two programs share the name.
 */
export async function profileOf(w: World, name: string): Promise<TerminalProfile | undefined> {
	return onProfiles(w, w.owner, async (profiles, ctx) => {
		const listed = await until(profiles.listed, (read) => read !== undefined, within("the profiles", ctx));
		if (listed.kind !== "found") throw new Error(`no profiles: ${listed.details}`);
		return listed.profiles.profiles.find((profile) => profile.name === name || profile.name.startsWith(`${name} (`));
	});
}

/** `who` with a real sign-in of the sign-in plugin's (a single-use address signs in as one). */
export async function signedIn(w: World, who: Person): Promise<Person & { readonly signIn: SignInId }> {
	const { signIn } = await w.server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{
					person: who.person,
					name: who.name,
					provider: "test",
					subject: who.person,
					label: "test",
					kind: "browser",
				},
				ctx,
			),
		context,
	);
	return { ...who, signIn };
}

/** A page's attach socket: what it got so far (text messages parsed, output decoded), and its end. */
export type Attached = {
	readonly socket: WebSocket;
	/** The text messages, in order. */
	readonly messages: unknown[];
	/** Every binary frame decoded, appended (snapshots and output). */
	text(): string;
	/** Resolves with the close code once the socket closed. */
	readonly closed: Promise<number>;
};

/** Opens the attach socket at `url` (a path with its single-use token) on `w`'s server. */
export async function attachTo(w: World, url: string): Promise<Attached> {
	const socket = new WebSocket(`ws://127.0.0.1:${w.server.port}${url}`);
	const messages: unknown[] = [];
	const bytes: string[] = [];
	const decoder = new TextDecoder();
	socket.on("message", (data, binary) => {
		const text = decoder.decode(data as Buffer);
		if (binary) bytes.push(text);
		else messages.push(JSON.parse(text));
	});
	const closed = new Promise<number>((resolve) => socket.once("close", (code) => resolve(code)));
	await new Promise<void>((resolve, reject) => {
		socket.once("open", () => resolve());
		socket.once("error", reject);
	});
	return { socket, messages, text: () => bytes.join(""), closed };
}

/** Where `w`'s session works: its folder on This device, a place to open a terminal at. */
export function here(w: World): TerminalPlace {
	return { machine: w.device, folder: w.dir as FolderPath };
}
