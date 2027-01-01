// A Radius machine's channel (`channel.ts`) and the server's relay (`relay.ts`, with `relayed.ts`), against a stand-in
// Radius serving each channel with a real `pi-env serve`: a channel sends the head with the pi-env token and the
// owner's bearer, then carries pi-env's protocol; an opening ended while its bearer came opens nothing; a refused upgrade says why from its own status (offline, removed, the
// bearer refused), with the listing down; no Radius body reaches a problem (the bearer echoed in one stays out, and the
// server's log has it redacted); a connection through the relay works with its ticket, an unknown or revoked ticket is
// refused, revoking closes an open channel, and a refusal crosses the relay as its message key alone; under a TMPDIR too
// long for its socket the relay listens in the per-user temporary folder (macOS).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Problem, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Connection } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { longTemp } from "../../../test/long-temp.ts";
import { eventually } from "../../../test/until.ts";
import { openChannel } from "../channel.ts";
import type { RadiusAccessValue } from "../contract.server.ts";
import { RadiusMachine, type RadiusMachineId } from "../contract.ts";
import { messages } from "../messages.ts";
import { problemOf, radiusError } from "../problems.ts";
import { listMachines } from "../radius-api.ts";
import { Relay, type Ticketed } from "../relay.ts";
import { relayed } from "../relayed.ts";
import { BEARER, DAEMON_SKIP, type StandInRadius, startRadius } from "./radius.ts";
import { type TextsHost, textsHost } from "./texts-host.ts";

let radius: StandInRadius;
let dir: string;
let logged: string[];
let texts: TextsHost;
const warn = console.warn;

before(async () => {
	if (DAEMON_SKIP !== false) return;
	radius = await startRadius();
	texts = await textsHost();
	dir = await mkdtemp(join(tmpdir(), "pi-roam-radius-channel-"));
});

after(async () => {
	await texts?.close();
	await radius?.close();
	if (dir !== undefined) await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
	logged = [];
	console.warn = (...words: unknown[]) => logged.push(words.join(" "));
});

afterEach(() => {
	console.warn = warn;
	if (radius !== undefined) radius.listingDown = false;
});

/** The owner's access at the stand-in, with `bearer`. */
function access(bearer = BEARER): RadiusAccessValue {
	return { gateway: radius.gateway, principal: "principal-1", organization: "org-1", token: async () => bearer };
}

/** A connection to machine `server` through Radius with `access`, and the problem its channel last failed with. */
function connectionTo(server: string, through: RadiusAccessValue | undefined) {
	const seen: { problem?: Problem } = {};
	const connection = new Connection({
		transport: (token, events) =>
			openChannel(through, server, token, events, context).catch((error: unknown) => {
				seen.problem = problemOf(error, messages.message("connectFailed"));
				throw error;
			}),
	});
	return { connection, seen };
}

describe("a Radius machine's channel", { skip: DAEMON_SKIP }, () => {
	it("sends the head with pi-env's token, then carries pi-env's protocol", async () => {
		const server = radius.add("Laptop");
		const { connection } = connectionTo(server, access());
		try {
			const info = await connection.info();
			assert.equal(info.protocol, 1);
			const head = radius.heads.at(-1) as { type: string; token: string };
			assert.equal(head.type, "pi-env");
			assert.match(head.token, /^[0-9a-f]+$/);
		} finally {
			connection.close();
		}
		await eventually(() => assert.equal(radius.open(), 0, "closing the connection closes its channel"));
	});

	it("says why it was refused from the upgrade's own status, the listing down", async () => {
		radius.listingDown = true;
		const online = radius.add("Online");
		const offline = radius.add("Asleep", "offline");
		const cases: [string, RadiusAccessValue | undefined, string][] = [
			[online, undefined, "notSignedIn"],
			[online, access("stale"), "sessionEnded"],
			[offline, access(), "machineOffline"],
			["00000000-0000-4000-8000-000000000000", access(), "machineRemoved"],
		];
		for (const [server, through, key] of cases) {
			const { connection, seen } = connectionTo(server, through);
			try {
				await assert.rejects(connection.info());
				assert.equal(seen.problem?.message.key, key);
			} finally {
				connection.close();
			}
		}
	});

	it("opens nothing for an opening ended while its bearer came", async () => {
		const server = radius.add("Laptop");
		const stop = new AbortController();
		const ending: RadiusAccessValue = {
			...access(),
			token: async () => {
				stop.abort();
				return BEARER;
			},
		};
		const heads = radius.heads.length;
		const events = { data: () => {}, log: () => {}, end: () => {} };
		await assert.rejects(openChannel(ending, server, "ab", events, withAbortSignal(stop.signal, context)));
		assert.equal(radius.heads.length, heads, "no channel opened at Radius");
	});

	it("keeps Radius's body out of every problem, and the bearer out of the server's log", async () => {
		const { connection, seen } = connectionTo(radius.add("Asleep", "offline"), access());
		try {
			await assert.rejects(connection.info());
		} finally {
			connection.close();
		}
		radius.listingDown = true;
		const listing = await listMachines(access(), context).then(
			() => undefined,
			(error: unknown) => problemOf(error, messages.message("radiusFailed")),
		);
		for (const problem of [seen.problem, listing]) {
			assert.ok(problem !== undefined);
			assert.doesNotMatch(JSON.stringify(problem), new RegExp(BEARER), "no bearer in a problem");
			assert.doesNotMatch(problem.details, /you sent/, "no Radius body in a problem");
		}
		assert.equal(logged.length, 2, "both refusals logged");
		for (const line of logged) {
			assert.match(line, /\[redacted\]/, "the bearer redacted in the log");
			assert.doesNotMatch(line, new RegExp(BEARER), "no bearer in the server's log");
		}
	});

	it("leaves Radius's answer out of the log whole while the providers plugin, which redacts it, is off", async () => {
		await texts.providersOff();
		try {
			radius.listingDown = true;
			await assert.rejects(listMachines(access(), context));
			assert.equal(logged.length, 1, "the refusal logged");
			assert.match(logged[0]!, /its answer is left out/);
			assert.doesNotMatch(logged[0]!, /you sent/, "nothing of the answer");
		} finally {
			await texts.close();
			texts = await textsHost();
		}
	});
});

describe("the server's relay", { skip: DAEMON_SKIP }, () => {
	it("opens a connection with its ticket; refuses an unknown or revoked one; revoking closes an open channel", async () => {
		const server = radius.add("Build box");
		const machine = ids.thing("box", RadiusMachine) as RadiusMachineId;
		const relay = await Relay.start<Ticketed>(join(dir, "data"), (_ticketed, token, events) =>
			openChannel(access(), server, token, events, context),
		);
		const target = relay.issue({ key: "agent", machine });
		const connections: Connection[] = [];
		const through = (to: typeof target) => {
			const connection = new Connection({ transport: (token, events) => relayed(to, token, events) });
			connections.push(connection);
			return connection;
		};
		try {
			await through(target).info();
			assert.equal(radius.open(), 1, "a channel through the relay");
			assert.equal(target.ticket.includes(BEARER), false);
			await assert.rejects(
				through({ ...target, ticket: "0".repeat(64) }).info(),
				/staleTarget/,
				"an unknown ticket is refused",
			);
			relay.revoke("agent");
			await eventually(() => assert.equal(radius.open(), 0, "revoking closes the open channel"));
			await assert.rejects(through(target).info(), /staleTarget/, "a revoked ticket is refused");
		} finally {
			for (const connection of connections) connection.close();
			await relay.end();
		}
	});

	it("listens under a TMPDIR too long for its socket, in the per-user temporary folder (macOS)", async () => {
		const long = await longTemp("/pi-radius-0123abcd/relay.sock");
		const usual = process.env.TMPDIR;
		process.env.TMPDIR = long;
		const machine = ids.thing("box", RadiusMachine) as RadiusMachineId;
		let relay: Relay<Ticketed> | undefined;
		let connection: Connection | undefined;
		try {
			relay = await Relay.start<Ticketed>(join(dir, "long"), async () => {
				throw radiusError(messages.message("machineOffline"), "offline");
			});
			if (process.platform !== "darwin") {
				assert.ok(relay.socket.startsWith(long), "TMPDIR stays elsewhere");
				assert.ok(Buffer.byteLength(relay.socket) > 103, "too long for macOS");
				return;
			}
			assert.ok(!relay.socket.startsWith(long), "not in the too long TMPDIR");
			const issued = relay.issue({ key: "agent", machine });
			connection = new Connection({ transport: (token, events) => relayed(issued, token, events) });
			await assert.rejects(connection.info(), /machineOffline/, "a connection reaches the relay");
		} finally {
			if (usual === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = usual;
			connection?.close();
			await relay?.end();
			await rm(long, { recursive: true, force: true });
		}
	});

	it("passes a refusal as its message key alone", async () => {
		const machine = ids.thing("box", RadiusMachine) as RadiusMachineId;
		const relay = await Relay.start<Ticketed>(join(dir, "refusing"), async () => {
			throw radiusError(messages.message("machineOffline"), `Radius answered 503; you sent: Bearer ${BEARER}`);
		});
		const connection = new Connection({
			transport: (token, events) => relayed(relay.issue({ key: "agent", machine }), token, events),
		});
		try {
			const refused = await connection.info().then(
				() => "connected",
				(error: Error) => error.message,
			);
			assert.match(refused, /machineOffline/);
			assert.doesNotMatch(refused, /you sent|Radius answered/, "no details cross the relay");
		} finally {
			connection.close();
			await relay.end();
		}
	});
});
