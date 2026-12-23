// What the terminals' component tests do in the test process: open, type into, rename and close a session's terminals as
// the owner and the session's agents do, beside the page; the machine's connection dropped; and a socket to attach to.

import type { AddressInfo } from "node:net";
import {
	type ChordError,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { WebSocketServer } from "ws";
import type { TerminalId } from "../contract.ts";
import { liveHost } from "../host.ts";
import { MachineTerminals, type TerminalPlace, Terminals, TerminalTools } from "../own.ts";
import { dropConnections, opensIn } from "./terminals.server.ts";

/** Calls `work` on `session`'s terminals as the machine's owner. */
async function asOwner<T>(
	session: SessionId,
	work: (terminals: Reference<typeof Terminals>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const server = caseServer();
	return server.host.root(async (ctx) => work(await ctx.get(Terminals, { session }), ctx), context, {
		principal: await owner(server, context),
	});
}

/** The owner opens a terminal at `at` in `session` of Pi `pi`; its id. */
export async function openTerminal(pi: WorkspaceId, session: SessionId, at: TerminalPlace): Promise<TerminalId> {
	opensIn(pi);
	return asOwner(session, async (terminals, ctx) => {
		const { terminal } = await terminals.open({ at, size: { cols: 80, rows: 24 } }, ctx);
		return terminal;
	});
}

/** The owner kills `terminal`, whatever runs in it. */
export async function closeTerminal(session: SessionId, terminal: TerminalId): Promise<void> {
	await asOwner(session, (terminals, ctx) => terminals.close({ terminal, force: true }, ctx));
}

/** The owner kills kept terminal `kept` of `machine` from its Settings elsewhere: its list is read anew at once. */
export async function killKept(workspace: WorkspaceId, machine: MachineId, kept: string): Promise<void> {
	const server = caseServer();
	await server.host.root(
		async (ctx) => (await ctx.get(MachineTerminals, { workspace, machine })).kill({ kept }, ctx),
		context,
		{ principal: await owner(server, context) },
	);
}

/** The owner renames `terminal`. */
export async function renameTerminal(session: SessionId, terminal: TerminalId, name: string): Promise<void> {
	await asOwner(session, (terminals, ctx) => terminals.rename({ terminal, name } as never, ctx));
}

/** The session's agents type `line` and Enter into `terminal`; resolves once its output shows `pattern`. */
export async function typeAsAgents(
	session: SessionId,
	terminal: TerminalId,
	line: string,
	pattern: string,
): Promise<void> {
	await caseServer().host.root(
		async (ctx) => {
			const tools = await ctx.get(TerminalTools, { session });
			const wait = { until: "match", pattern, ignoreCase: false, timeoutMs: 120_000 } as const;
			const key = `type-${++typed}`;
			await tools.send({ key, target: { kind: "terminal", terminal }, keys: [line, "Enter"], wait }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}
let typed = 0;

/** This device stops answering: its connection is gone. */
export async function dropMachine(): Promise<void> {
	await dropConnections();
}

/** What the terminals' objects refuse with while their host restarts, as the link carries it. */
export async function restarting(): Promise<ReturnType<ChordError["toJSON"]>> {
	try {
		liveHost({ kind: "restarting" });
	} catch (error) {
		if (isChordError(error)) return error.toJSON();
	}
	throw new Error("a restarting host refuses");
}

/** A socket server on this machine, for a socket to open at; its port. */
export async function listen(): Promise<number> {
	sockets = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	await new Promise((listening) => sockets!.once("listening", listening));
	return (sockets.address() as AddressInfo).port;
}
let sockets: WebSocketServer | undefined;

/** Ends `listen`'s server. */
export async function unlisten(): Promise<void> {
	for (const client of sockets?.clients ?? []) client.terminate();
	await new Promise((closed) => sockets?.close(closed) ?? closed(undefined));
}
