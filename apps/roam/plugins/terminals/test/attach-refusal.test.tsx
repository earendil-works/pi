// The attach socket's loop in a page (`attach-socket.ts`): an address refused for good (no Use on the terminal's machine)
// is said once and never asked again; a failure of the link is asked again; the host restarting (an apply, a server
// restart: `liveHost`'s refusal) is asked again and the socket opens once it is live; a stop ends the attempt's call with
// it.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ChordError, type ConnectionState, type Context, forbidden } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { actionOverlap } from "../../../test/action-overlap.ts";
import { AttachSocket } from "../attach-socket.ts";
import { listen, restarting, unlisten } from "./terminals-case.node.ts";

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
	beforeEach(async () => void (await componentPage({ builtIns: [] })));

	// Page audit: a refusal ended the attempt without making it final, so the loop asked again forever (250 ms doubling
	// to 5 s), the footer saying Connecting.
	it("says a refusal for good once and asks no more", async () => {
		const { socket, asked, refused } = refusing(() => forbidden("no Use on the machine"));
		// Beside it, one whose link failed: how long an asking again takes.
		const beside = refusing(() => new Error("the link is down"));
		socket.start();
		beside.socket.start();
		await waitFor(() => assert.ok(beside.asked.length > 2, `asked ${beside.asked.length} times beside it`));
		socket.stop();
		beside.socket.stop();
		assert.equal(asked.length, 1);
		assert.equal(refused.length, 1);
	});

	it("asks again after a failure of the link, and its stop ends the call under way", async () => {
		const { socket, asked, refused } = refusing(() => new Error("the link is down"));
		socket.start();
		await waitFor(() => assert.ok(asked.length > 1, `asked ${asked.length} times`));
		socket.stop();
		assert.equal(refused.length, 0);
		assert.ok(asked.every((ctx) => ctx.abortSignal?.aborted === true));
	});

	// Round 2 (terminals auditor): every `invalid` was taken for a refusal for good, and the host restarting refused
	// `invalid`, so a terminal shown across an apply or a restart never reconnected.
	it("asks again while the host restarts, and connects to the terminal once it is live", async (t) => {
		t.after(() => unlisten());
		const port = await listen();
		const asked: Context[] = [];
		const refused: unknown[] = [];
		const states: ConnectionState[] = [];
		const socket = new AttachSocket(
			async (ctx) => {
				asked.push(ctx);
				// The first while the host restarts: the refusal the terminals' objects answer then.
				if (asked.length === 1) throw new ChordError(await restarting());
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
		socket.start();
		await waitFor(() => assert.ok(socket.open));
		assert.equal(asked.length, 2);
		assert.deepEqual(refused, []);
		// Waiting after the restart's refusal, then trying again, connected: never ended for good.
		assert.deepEqual(states, ["connecting", "waiting", "connecting", "connected"]);
		socket.stop();
	});
});
