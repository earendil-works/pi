// The attach socket's loop on a page stand-in's window (`attach-socket.ts`): an address refused for good (no Use on the
// terminal's machine) is said once and never asked again; a failure of the link is asked again; the host restarting (an
// apply, a server restart: `liveHost`'s refusal) is asked again and the socket opens once it is live; a stop ends the
// attempt's call with it.

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ConnectionState,
	type Context,
	BACKGROUND_CONTEXT as context,
	forbidden,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { WebSocket as NodeWebSocket, WebSocketServer } from "ws";
import { actionOverlap } from "../../../test/action-overlap.ts";
import { AttachSocket } from "../attach-socket.ts";
import { liveHost } from "../host.ts";

const pi = ids.workspace("pi");

/** The view's latest run. */
const runOf = () => actionOverlap;

/** Nothing to do with what a socket delivers here: none opens. */
const IGNORED = () => {};

/** A socket whose every attach answers `refusal`, each ask's context in `asked`, each refusal told in `refused`. */
function refusing(refusal: () => Error) {
	const asked: Context[] = [];
	const refused: unknown[] = [];
	const socket = new AttachSocket(
		async (ctx) => {
			asked.push(ctx);
			throw refusal();
		},
		runOf,
		{ onBytes: IGNORED, onMessage: IGNORED, onOpened: IGNORED, onState: IGNORED, onRefused: (e) => refused.push(e) },
	);
	return { socket, asked, refused };
}

describe("the attach socket's loop", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" } }, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit: a refusal ended the attempt without making it final, so the loop asked again forever (250 ms doubling
	// to 5 s), the footer saying Connecting.
	it("says a refusal for good once and asks no more", async () => {
		const { socket, asked, refused } = refusing(() => forbidden("no Use on the machine"));
		socket.start();
		await new Promise((turn) => setTimeout(turn, 1500));
		socket.stop();
		assert.equal(asked.length, 1);
		assert.equal(refused.length, 1);
	});

	it("asks again after a failure of the link, and its stop ends the call under way", async () => {
		const { socket, asked, refused } = refusing(() => new Error("the link is down"));
		socket.start();
		await new Promise((turn) => setTimeout(turn, 1000));
		socket.stop();
		assert.ok(asked.length > 1, `asked ${asked.length} times`);
		assert.equal(refused.length, 0);
		assert.ok(asked.every((ctx) => ctx.abortSignal?.aborted === true));
	});

	// Round 2 (terminals auditor): every `invalid` was taken for a refusal for good, and the host restarting refused
	// `invalid`, so a terminal shown across an apply or a restart never reconnected.
	it("asks again while the host restarts, and connects to the terminal once it is live", async () => {
		const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
		await new Promise((listening) => server.once("listening", listening));
		const { port } = server.address() as AddressInfo;
		const asked: Context[] = [];
		const refused: unknown[] = [];
		const states: ConnectionState[] = [];
		const socket = new AttachSocket(
			async (ctx) => {
				asked.push(ctx);
				// The first while the host restarts: the refusal the terminals' objects answer then.
				if (asked.length === 1) liveHost({ kind: "restarting" });
				return { url: `ws://127.0.0.1:${port}/attach` };
			},
			runOf,
			{
				onBytes: IGNORED,
				onMessage: IGNORED,
				onOpened: IGNORED,
				onState: (state) => states.push(state),
				onRefused: (e) => refused.push(e),
			},
		);
		// A socket of Node's (`ws`, the same API): jsdom's never reports its open here.
		const pageSocket = globalThis.WebSocket;
		globalThis.WebSocket = NodeWebSocket as unknown as typeof WebSocket;
		try {
			socket.start();
			await waitFor(() => assert.ok(socket.open));
			assert.equal(asked.length, 2);
			assert.deepEqual(refused, []);
			// Waiting after the restart's refusal, then trying again, connected: never ended for good.
			assert.deepEqual(states, ["connecting", "waiting", "connecting", "connected"]);
		} finally {
			socket.stop();
			globalThis.WebSocket = pageSocket;
			await new Promise((closed) => server.close(closed));
		}
	});
});
