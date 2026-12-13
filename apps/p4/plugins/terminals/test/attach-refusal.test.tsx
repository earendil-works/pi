// The attach socket's loop on a page stand-in's window (`attach-socket.ts`): an address refused for good (no Use on the
// terminal's machine) is said once and never asked again; a failure of the link is asked again; a stop ends the
// attempt's call with it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, forbidden } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { AttachSocket } from "../attach-socket.ts";

const pi = ids.workspace("pi");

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
});
