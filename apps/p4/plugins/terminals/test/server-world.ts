// The server tests' world (test code): p4's real server with a project and a session working in a folder of the
// case's own on This device, the owner and other people, `Terminals` held as one of them, the attach socket opened as a
// browser opens it, and the end of every kept terminal the case left on this machine (they outlive the server). The
// shells are `/bin/sh`: a prompt the cases can wait for.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	type SessionId,
	type SignInId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import {
	type ApplyResult,
	Connection,
	closeTerminal,
	listTerminals,
	OneThing,
	piEnvDaemons,
	WebSocket,
} from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, owner, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { Terminals, TerminalTools } from "../contract.ts";
import { terminalsPlugin } from "../plugin.ts";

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
	process.env.SHELL = SHELL;
	process.env.ENV = "";
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-terminals-")));
	const copy = options.copy === true ? join(dir, "built-in") : undefined;
	if (copy !== undefined) await cp(PLUGINS, copy, { recursive: true });
	const server = await testServer(copy === undefined ? {} : { builtIn: copy }, context);
	const made = await server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsStore, {});
		const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const make = (kind: string, workspace: WorkspaceId, name: string, input: object) =>
			things.makeWorkspace({ kind: kind as typeof Project.name, workspace, name, input, by: BY }, ctx);
		const project = await make(Project.name, pi, "webshop", { folder: dir });
		const location = { machine: device, folder: dir };
		const session = sessionOf(await make(SessionWorkspace.name, project, "Deploy fix", { location }));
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
	const pi = await w.server.host.root(async (ctx) => (await ctx.get(ThingsStore, {})).pi({}, ctx), context);
	try {
		assert.deepEqual(w.server.errors, []);
		await w.server.close(context);
	} finally {
		await killKept(pi);
		await rm(w.dir, { recursive: true, force: true });
	}
}

/** Kills the kept terminals of Pi `pi`'s scope on this machine, through a daemon of the test's own. */
export async function killKept(pi: WorkspaceId): Promise<void> {
	const connection = new Connection({ command: [daemon()] });
	try {
		const scope = scopeOf(pi);
		for (const { id } of await listTerminals(connection, scope)) await closeTerminal(connection, scope, id);
	} finally {
		connection.close();
	}
}

/** The kept terminals of Pi `pi` on this machine, as a daemon of the test's own lists them. */
export async function keptOf(pi: WorkspaceId): Promise<Awaited<ReturnType<typeof listTerminals>>> {
	const connection = new Connection({ command: [daemon()] });
	try {
		return await listTerminals(connection, scopeOf(pi));
	} finally {
		connection.close();
	}
}

/** The kept terminals' scope of Pi `pi` (the host's). */
export function scopeOf(pi: WorkspaceId): string {
	return `${terminalsPlugin.id("kept")}:${pi}`;
}

/** This machine's daemon: the tests need one. */
function daemon(): string {
	const found = piEnvDaemons().local;
	assert.ok(found !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
	return found;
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
		const things = await ctx.get(ThingsStore, {});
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
