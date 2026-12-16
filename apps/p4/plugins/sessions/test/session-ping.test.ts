// `session_start` pings to pi.dev (`session-ping.ts`): one per UTC day per server process, with the User-Agent,
// sent on session creation and applied worker reports; suppressed when offline or with no catalog origin.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import { formatUserAgent, PI_AI_VERSION, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { deadlines, eventually } from "../../../test/until.ts";
import { OwnAgent, type Report } from "../own.ts";
import { createSessionPing } from "../session-ping.ts";
import { asWorker, type SessionsServer, sessionsServer } from "./sessions.ts";

type RecordedRequest = {
	readonly method: string;
	readonly url: URL;
	readonly userAgent: string | undefined;
};

type PingStandIn = {
	readonly origin: string;
	readonly requests: RecordedRequest[];
	close(): Promise<void>;
};

async function pingStandIn(): Promise<PingStandIn> {
	const requests: RecordedRequest[] = [];
	const server = createServer((request, response) => {
		requests.push({
			method: request.method ?? "",
			url: new URL(request.url ?? "/", "http://stand-in"),
			userAgent: request.headers["user-agent"],
		});
		request.resume();
		response.writeHead(204).end();
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	const { port } = server.address() as AddressInfo;
	return {
		origin: `http://127.0.0.1:${port}`,
		requests,
		close: async () => {
			const closed = new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			);
			server.closeAllConnections();
			await closed;
		},
	};
}

const PI_ROAM_USER_AGENT = formatUserAgent({
	userAgent: "detailed",
	version: PI_AI_VERSION,
	client: "pi-roam",
});

function whole(seq: number): Report {
	return {
		kind: "whole",
		seq,
		run: { kind: "idle" },
		busy: 0,
		conversations: [],
		lastMessageAt: ids.epochMs(0),
		answeredAt: ids.epochMs(0),
		wakeAt: null,
		active: false,
	};
}

/** Points the test server's catalog origin at `origin`. */
async function withCatalogOrigin(s: SessionsServer, origin: string): Promise<void> {
	const runtime = (await s.n.host.registry(ServerRuntime, context)).value;
	(runtime as { modelCatalogOrigin: string | null }).modelCatalogOrigin = origin;
}

function reportAsWorker(s: SessionsServer, session: SessionId, report: Report): Promise<void> {
	return asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			assert.deepEqual(await own.report(report, ctx), { kind: "applied" });
		},
		context,
	);
}

describe("createSessionPing", () => {
	it("sends one Pi Roam session_start per UTC day", (t) => {
		const armed = deadlines(t);
		const calls: Request[] = [];
		let clock = Date.UTC(2026, 11, 16, 12);
		const pinger = createSessionPing({
			origin: () => "https://pi.dev",
			now: () => clock,
			offline: () => false,
			send: async (input, init) => {
				calls.push(new Request(input, init));
				return new Response(null, { status: 204 });
			},
		});

		pinger.ping();
		pinger.ping();
		assert.equal(calls.length, 1);
		assert.equal(calls[0]?.url, "https://pi.dev/api/session-start");
		assert.equal(calls[0]?.method, "POST");
		assert.equal(calls[0]?.headers.get("user-agent"), PI_ROAM_USER_AGENT);
		assert.equal(armed[0]?.ms, 4_000);

		clock += 24 * 60 * 60 * 1000;
		pinger.ping();
		assert.equal(calls.length, 2);
	});

	it("sends nothing without an origin or when offline", (t) => {
		deadlines(t);
		const calls: Request[] = [];
		const send = async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push(new Request(input, init));
			return new Response(null, { status: 204 });
		};
		createSessionPing({ origin: () => null, now: () => 0, offline: () => false, send }).ping();
		createSessionPing({ origin: () => "https://pi.dev", offline: () => true, now: () => 0, send }).ping();
		assert.equal(calls.length, 0);

		const previous = process.env.PI_OFFLINE;
		process.env.PI_OFFLINE = "1";
		try {
			createSessionPing({ origin: () => "https://pi.dev", now: () => 0, send }).ping();
		} finally {
			if (previous === undefined) delete process.env.PI_OFFLINE;
			else process.env.PI_OFFLINE = previous;
		}
		assert.equal(calls.length, 0);
	});
});

describe("the session ping", () => {
	let stand: PingStandIn | undefined;
	let s: SessionsServer | undefined;
	let previousOffline: string | undefined;

	beforeEach(() => {
		previousOffline = process.env.PI_OFFLINE;
		delete process.env.PI_OFFLINE;
	});

	afterEach(async () => {
		if (previousOffline === undefined) delete process.env.PI_OFFLINE;
		else process.env.PI_OFFLINE = previousOffline;
		await s?.close();
		await stand?.close();
		s = undefined;
		stand = undefined;
	});

	it("is sent when a session is created", async () => {
		stand = await pingStandIn();
		s = await sessionsServer(context);
		await withCatalogOrigin(s, stand.origin);

		await s.session("Robot");
		await eventually(
			() => stand?.requests.length,
			(length) => length === 1,
		);
		assert.equal(stand.requests[0]?.method, "POST");
		assert.equal(stand.requests[0]?.url.pathname, "/api/session-start");
		assert.equal(stand.requests[0]?.userAgent, PI_ROAM_USER_AGENT);
	});

	it("is suppressed by PI_OFFLINE on creation and sent on worker reports", async (t) => {
		stand = await pingStandIn();
		const fetch = t.mock.method(globalThis, "fetch");
		s = await sessionsServer(context);
		await withCatalogOrigin(s, stand.origin);

		process.env.PI_OFFLINE = "1";
		const session = await s.session("Robot");
		delete process.env.PI_OFFLINE;
		assert.equal(fetch.mock.callCount(), 0, "no ping is sent while offline");

		s.current.set(session, s.n.host.incarnation);
		await reportAsWorker(s, session, whole(1));
		assert.equal(fetch.mock.callCount(), 1, "the report sends the ping");
		await eventually(
			() => stand?.requests.length,
			(length) => length === 1,
		);
	});
});
