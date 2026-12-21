// How an attach socket follows its person's access (`followAccess`, `attach.ts`), over a stand-in watch of the
// machines' list and a stand-in socket; the socket on Pi Roam's real server is `terminals-object.test.ts`'s. Pins: no
// access left ends the socket for good (its `lost`), another access closes it to be attached again (`CLOSE_ACCESS`),
// and so do a failed read of the list and a watch that ended without being stopped; a stopped watch closes nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type MachineAccess, type MachineRow, MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type AccessWatch, followAccess } from "../attach.ts";
import { CLOSE_ACCESS } from "../socket-protocol.ts";

const MACHINE = ids.thing("m", MachineV1);

/** A watch as `followAccess` reads one: the case calls its listener and ends it. */
function standInWatch() {
	let listener: Parameters<AccessWatch["start"]>[0] | undefined;
	let end: (ended: { readonly kind: string }) => void = () => {};
	const watch: AccessWatch = {
		start: (given) => {
			listener = given;
		},
		closed: new Promise((resolve) => {
			end = resolve;
		}),
	};
	return {
		watch,
		/** The list now gives the person `access` on the machine. */
		access: (access: MachineAccess) => listener!({ kind: "value", value: { rows: [row(access)] } }),
		failed: () => listener!({ kind: "failed" }),
		end,
	};
}

/** The machine's row in the list, with `access`. */
function row(access: MachineAccess): Static<typeof MachineRow> {
	return { machine: MACHINE, name: "m", sortName: "m", access, agentsWork: true, status: "ready" };
}

/** A socket recording its close. */
function standInSocket() {
	const closes: number[] = [];
	return { socket: { close: (code?: number) => void closes.push(code ?? 0) }, closes };
}

/** `followAccess` for a socket that carries Use, over stand-ins. */
function followed() {
	const watch = standInWatch();
	const { socket, closes } = standInSocket();
	const lost = new AbortController();
	followAccess(watch.watch, MACHINE, "use", socket, lost);
	return { ...watch, closes, lost };
}

describe("an attach socket following its person's access", () => {
	it("ends for good once no access is left, and is attached again at another access", async () => {
		const first = followed();
		await first.access("none");
		assert.deepEqual([first.lost.signal.aborted, first.closes], [true, []]);
		const second = followed();
		await second.access("use");
		assert.deepEqual(second.closes, [], "the same access keeps it");
		await second.access("read");
		assert.deepEqual(second.closes, [CLOSE_ACCESS]);
	});

	it("is attached again when a read of the list fails", async () => {
		const { failed, closes, lost } = followed();
		await failed();
		assert.deepEqual([closes, lost.signal.aborted], [[CLOSE_ACCESS], false], "a failed read left the socket open");
	});

	it("is attached again when the watch ends without being stopped, and kept when stopped", async () => {
		const ended = followed();
		ended.end({ kind: "ended" });
		await ended.watch.closed;
		assert.deepEqual(ended.closes, [CLOSE_ACCESS], "an ended watch left the socket open");
		const stopped = followed();
		stopped.end({ kind: "stopped" });
		await stopped.watch.closed;
		assert.deepEqual(stopped.closes, []);
	});
});
