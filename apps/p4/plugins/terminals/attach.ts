// The attach socket (`/x/pi.terminals/attach/<session>/<terminal>`): a page's live view of one terminal.
// Signed in by the single-use address `Terminals.attach` answered (a URL token for that path only), it is the person's:
// it follows `Machines { workspace: session }` as them for the whole connection. Their access to the terminal's machine
// decides what the socket carries: Use, the terminal both ways; Read, its screen alone (the viewer drops their keys,
// sizes and colours). Losing every access closes it for good (`CLOSE_FORBIDDEN`); a change between Use and Read closes
// it so the page attaches again with the new access (`CLOSE_ACCESS`). A reload of this plugin terminates it (Chord),
// and the page attaches again.

import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	isChordError,
	type P4Principal,
	type Reference,
	SessionId,
	type Static,
} from "@earendil-works/p4/v1";
import { type MachineAccess, type MachineRow, Machines } from "@earendil-works/p4/v1/environments";
import { abortWhenLost, Http, type HttpRequest, type WebSocketHandle } from "@earendil-works/p4/v1/server";
import { TerminalId } from "./contract.ts";
import { type RunningTerminals, RunningTerminalsRegistry } from "./host.ts";
import { ATTACH_PATH } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";
import type { RunningTerminal } from "./running.ts";
import { CLOSE_ACCESS, CLOSE_FORBIDDEN, CLOSE_GONE, CLOSE_RESTART } from "./socket-protocol.ts";
import { Viewer } from "./viewer.ts";

/** Serves the attach socket on `host`. */
export function serveAttach(host: FacetHost<P4Principal>): void {
	contribute(host, terminalsPlugin.id("attach"), (self) => {
		const running = self.registry(RunningTerminalsRegistry);
		self.contribute(Http, {
			sockets: {
				[`${ATTACH_PATH}/:session/:terminal`]: (socket, request, ctx) =>
					attach(socket, request, running.value, ctx),
			},
		});
	});
}

/** Attaches `socket` to the terminal `request`'s address names, as the person it is signed in as. */
async function attach(
	socket: WebSocketHandle,
	request: HttpRequest,
	running: RunningTerminals,
	ctx: Ctx,
): Promise<void> {
	const { session: asked, terminal: named } = request.params;
	// The address is the page's: checked against the brands' schemas.
	if (!valid(SessionId, asked) || !valid(TerminalId, named)) {
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	if (running.kind !== "live") {
		socket.close(CLOSE_RESTART, "restart");
		return;
	}
	const session = asked as SessionId;
	const terminal = running.host.find(session, named as TerminalId);
	if (terminal === undefined || ctx.principal?.kind !== "person") {
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	const machines = await machinesOf(session, ctx);
	if (machines === undefined) {
		socket.close(CLOSE_FORBIDDEN, "forbidden");
		return;
	}
	// One follow of the machines' list for the whole connection: the rule now, then each change of it.
	const watch = await machines.machines.watch(ctx).catch((error: unknown) => {
		machines.release();
		throw error;
	});
	const end = () => {
		void watch.stop();
		machines.release();
	};
	const access = accessOf(watch.value.rows, terminal);
	if (access === "none") {
		end();
		socket.close(CLOSE_FORBIDDEN, "forbidden");
		return;
	}
	// Closed while the rule was read (its headless terminal freed), or the socket gone: nothing to show.
	if (terminal.closed || socket.readyState !== socket.OPEN) {
		end();
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	const lost = new AbortController();
	abortWhenLost(machines, "machines", lost, ctx);
	watch.start(async (call) => {
		if (call.kind !== "value") return;
		const now = accessOf(call.value.rows, terminal);
		if (now === "none") lost.abort();
		// The viewer carries what the access at its start let it: another access is another socket.
		else if (now !== access) socket.close(CLOSE_ACCESS, "access");
	});
	lost.signal.addEventListener("abort", () => socket.close(CLOSE_FORBIDDEN, "forbidden"), { once: true });
	socket.once("close", () => {
		end();
		lost.abort();
	});
	new Viewer(socket, terminal, access).start();
}

/** `Machines` of `session` held as the request's person; none when they are not let in there. */
async function machinesOf(session: SessionId, ctx: Ctx): Promise<Reference<typeof Machines> | undefined> {
	try {
		return await ctx.get(Machines, { workspace: session });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return undefined;
		throw error;
	}
}

/** The person's access to `terminal`'s machine, as `rows` say (none without a row). */
function accessOf(rows: readonly Static<typeof MachineRow>[], terminal: RunningTerminal): MachineAccess {
	return rows.find((row) => row.machine === terminal.row.location.machine)?.access ?? "none";
}

/** Whether `value` is there and passes `schema`. */
function valid(schema: typeof SessionId | typeof TerminalId, value: string | undefined): boolean {
	return value !== undefined && checkValue(schema, value) === undefined;
}
