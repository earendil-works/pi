// The test carrier's server facet (test code): both machine kinds always ready, each reached through a stand-in host
// that places a folder as it is asked (a session's location on one is placed at its make), and the box's forwards kept
// in memory by an object of its own for the plugin's life: one per port (opening it again changes what it names,
// keeping how it was opened), ids `f1`, `f2`, ..., addresses `https://fwd--box--<id>.example` (and `pub--` while
// public), and every follower told each change, whole; an open's answer held back after its forward is stored while a
// test asks.

import {
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	type FolderPath,
	type FollowObserver,
	invalid,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Forward, ForwardId, ForwardStatus, MachineForwards } from "@earendil-works/p4/v1/ports";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import { thingServer } from "@earendil-works/p4/v1/server";
import { MachineHosts } from "@earendil-works/p4/v1/server/environments";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import { Bare, Box, type TestCarrier } from "./contract.ts";
import { testPortsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, Box, { implement: () => ({ status: constant("ready" as const) }) });
	thingServer(host, Bare, { implement: () => ({ status: constant("ready" as const) }) });
	contribute(host, testPortsPlugin.id("carrier"), (self) => {
		self.contribute(ForwardCarriers, [testCarrier()]);
	});
	for (const Kind of [Box, Bare])
		contribute(host, testPortsPlugin.id(`${Kind.name.slice(Kind.name.lastIndexOf(".") + 1)}-host`), (self) => {
			self.contribute(MachineHosts, self.writable({ kind: Kind.name, connect: async () => STAND_IN }));
		});
});

/**
 * Both kinds' connection: a stand-in environment that places a folder as it is asked (every full path is one of its
 * folders: `canonicalPath` and `fileInfo`, what `placedFolder` reads); no other member of `ExecutionEnv` is called.
 */
const STAND_IN = {
	host: {
		env: {
			canonicalPath: async (path: string) => ({ ok: true, value: path }),
			fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		} as unknown as ExecutionEnv,
		// Test code: the stand-in's own folder, as it places every one.
		home: "/home/box" as FolderPath,
		hidden: [],
		platform: "posix" as const,
	},
	close: () => {},
};

/** One box's forwards, whether it forwards, and its followers. */
type Kept = { value: MachineForwards; readonly observers: Set<FollowObserver<unknown>> };

const READY: ForwardStatus = { kind: "ready" };

/** The in-memory carrier (see the file's head). */
function testCarrier(): TestCarrier {
	const boxes = new Map<MachineId, Kept>();
	let next = 1;
	// While a test holds answers back: what an open waits for after storing its forward.
	let held: Promise<void> | undefined;
	const keptOf = (machine: MachineId): Kept => {
		let kept = boxes.get(machine);
		if (kept === undefined) {
			kept = { value: { status: READY, forwards: [] }, observers: new Set() };
			boxes.set(machine, kept);
		}
		return kept;
	};
	const set = (kept: Kept, value: MachineForwards) => {
		kept.value = value;
		for (const observer of kept.observers) {
			observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, BACKGROUND_CONTEXT);
		}
	};
	const change = (machine: MachineId, forward: ForwardId, changed: (row: Forward) => Forward): Forward => {
		const kept = keptOf(machine);
		const found = kept.value.forwards.find((row) => row.forward === forward);
		if (found === undefined) throw invalid("args", `test: no forward ${forward}`);
		const row = changed(found);
		set(kept, { ...kept.value, forwards: kept.value.forwards.map((one) => (one === found ? row : one)) });
		return row;
	};
	return {
		kind: Box.name,
		follow: async (machine, observer) => {
			const kept = keptOf(machine);
			kept.observers.add(observer);
			return { value: kept.value, detach: () => void kept.observers.delete(observer) };
		},
		read: async (machine) => keptOf(machine).value,
		open: async (machine, { port, name, public: open, opened }) => {
			const kept = keptOf(machine);
			if (kept.value.status.kind !== "ready") throw invalid("args", "test: this box can't forward now");
			const found = kept.value.forwards.find((row) => row.port === port);
			if (found !== undefined) {
				const row = change(machine, found.forward, (row) =>
					addresses({ ...row, name: name ?? row.name, public: open ?? row.public }),
				);
				await held;
				return row;
			}
			// The test carrier's own ids.
			const forward = `f${next++}` as ForwardId;
			const row = addresses({
				forward,
				port,
				name: name ?? "",
				public: open ?? false,
				opened,
				url: null,
				publicUrl: null,
			});
			set(kept, { ...kept.value, forwards: [...kept.value.forwards, row].sort((a, b) => a.port - b.port) });
			await held;
			return row;
		},
		setPublic: async (machine, { forward, public: open }) =>
			change(machine, forward, (row) => addresses({ ...row, public: open })),
		close: async (machine, forward) => {
			const kept = keptOf(machine);
			set(kept, { ...kept.value, forwards: kept.value.forwards.filter((row) => row.forward !== forward) });
		},
		setStatus: (machine, status) => {
			const kept = keptOf(machine);
			set(kept, { ...kept.value, status });
		},
		holdAnswers: () => {
			const release = Promise.withResolvers<void>();
			held = release.promise;
			return () => {
				held = undefined;
				release.resolve();
			};
		},
	};
}

/** `row` with its addresses. */
function addresses(row: Forward): Forward {
	return {
		...row,
		url: `https://fwd--box--${row.forward}.example`,
		publicUrl: row.public ? `https://pub--box--${row.forward}.example` : null,
	};
}
