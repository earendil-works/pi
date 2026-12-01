// The things bench (`bench/things.ts`) in the result format: run quick (10 rounds of the p4 side and its baseline, then
// one recorded run), it records each measure under its name with its unit and threshold: times with the default +10 %,
// counted work from the recorded run with any increase, the heap per holder and per round with the thresholds their
// same-code spread asks for, and the heap per held thing over Chord's own paired by round.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const COUNT = { kind: "absolute", amount: 0 } as const;
const BYTES = { kind: "absolute", amount: 8 } as const;
const PER_HOLD = { kind: "absolute", amount: 64 } as const;
const PER_ROUND = { kind: "absolute", amount: 16_384 } as const;

describe("the things bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("things");
		assert.equal(result.bench, "things");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["the seed's holds starting, the index cold", "ms", TIME, undefined, false, 10],
			["heap per held thing", "bytes/op", PER_HOLD, undefined, false, 10],
			["the seed's holds: index reads", "count", COUNT, undefined, false, 1],
			["a root change: its write", "ms", TIME, undefined, false, 100],
			["a root change: to its last agent holder", "ms", TIME, undefined, false, 100],
			["a root change: the write's wait (recorded)", "ms", TIME, undefined, false, 10],
			["a root change: the commit (recorded)", "ms", TIME, undefined, false, 10],
			["a root change: the index's adopt (recorded)", "ms", TIME, undefined, false, 10],
			["a leaf change: its write", "ms", TIME, undefined, false, 100],
			["a leaf change: to its holder", "ms", TIME, undefined, false, 100],
			["a leaf change: the write's wait (recorded)", "ms", TIME, undefined, false, 10],
			["a leaf change: the commit (recorded)", "ms", TIME, undefined, false, 10],
			["a leaf change: the index's adopt (recorded)", "ms", TIME, undefined, false, 10],
			["a worker's first question, cold", "ms", TIME, undefined, false, 100],
			["a worker's holds starting", "ms", TIME, undefined, false, 100],
			["a plain workspace made by server code", "ms", TIME, undefined, false, 200],
			["a removal's first commit", "ms", TIME, undefined, false, 200],
			["a source's cleanup with the persons it made", "ms", TIME, undefined, false, 100],
			["a rename: its write", "ms", TIME, undefined, false, 10],
			["a rename: to its last holder", "ms", TIME, undefined, false, 10],
			["a rename: index reads", "count", COUNT, undefined, false, 1],
			["a link elsewhere", "ms", TIME, undefined, false, 10],
			["a link elsewhere: index reads", "count", COUNT, undefined, false, 1],
			["a checked link from above", "ms", TIME, undefined, false, 10],
			["a checked link from above: rows read", "count", COUNT, undefined, false, 1],
			["facts map per thing", "bytes/op", BYTES, undefined, false, 10],
			["the picker of a person in Pi", "ms", TIME, undefined, false, 100],
			["the picker of a person in Pi: rows offered", "count", COUNT, undefined, false, 10],
			["the owner's picker", "ms", TIME, undefined, false, 100],
			["the owner's picker: rows offered", "count", COUNT, undefined, false, 10],
			["a leaf commit with a person's group views", "ms", TIME, undefined, false, 100],
			["a leaf commit with a person's group views: reads", "count", COUNT, undefined, false, 1],
			["a leaf commit with a person's group views: rows", "count", COUNT, undefined, false, 1],
			["a person's group views attaching", "ms", TIME, undefined, false, 10],
			["a person's group views attaching: reads", "count", COUNT, undefined, false, 1],
			["a person's group views attaching: rows", "count", COUNT, undefined, false, 1],
			["a group joined", "ms", TIME, undefined, false, 10],
			["a group joined: reads", "count", COUNT, undefined, false, 1],
			["a group joined: rows", "count", COUNT, undefined, false, 1],
			["a member added to a big group", "ms", TIME, undefined, false, 100],
			["a member added to a big group: loaded", "count", COUNT, undefined, false, 10],
			["a leaf commit asking overlapping group views", "ms", TIME, undefined, false, 100],
			["a leaf commit asking overlapping group views: reads", "count", COUNT, undefined, false, 1],
			["a leaf commit asking overlapping group views: rows", "count", COUNT, undefined, false, 1],
			["heap per holder of a family's thing", "bytes/op", PER_HOLD, undefined, false, 10],
			["heap per holder of the family's plain twin", "bytes/op", PER_HOLD, undefined, false, 10],
			["a family member uninstalled: to its last holder", "ms", TIME, undefined, false, 10],
			["a family member uninstalled: its holders built again", "count", COUNT, undefined, false, 10],
			["a family member uninstalled: another member's built again", "count", COUNT, undefined, false, 10],
			["a family member reinstalled: to its last holder", "ms", TIME, undefined, false, 10],
			["a family member reinstalled: its holders built again", "count", COUNT, undefined, false, 10],
			["a family member reinstalled: another member's built again", "count", COUNT, undefined, false, 10],
			["heap per uninstall and reinstall round", "bytes/op", PER_ROUND, undefined, false, 10],
			["heap per two plain reloads", "bytes/op", PER_ROUND, undefined, false, 10],
			["a new session: to its commit", "ms", TIME, undefined, false, 200],
			["a new session: to its made", "ms", TIME, undefined, false, 200],
			["a team archived or restored: the commit", "ms", TIME, undefined, false, 100],
			["a team archived or restored: to its last Workspace holder", "ms", TIME, undefined, false, 100],
			["a team archived or restored: objects built", "count", COUNT, undefined, false, 1],
			["archivedOf of every session, cold", "ms", TIME, undefined, false, 10],
			["archivedOf of every session, warm", "ms", TIME, undefined, false, 100],
			["the own answer at depth 1", "ms", TIME, undefined, false, 2000],
			["the own answer at depth 2", "ms", TIME, undefined, false, 2000],
			["the own answer at depth 3", "ms", TIME, undefined, false, 2000],
			["the own answer at depth 4", "ms", TIME, undefined, false, 2000],
			["a workspace member installed or removed: to its last holder", "ms", TIME, undefined, false, 100],
			["a workspace member installed or removed: views asked", "count", COUNT, undefined, false, 1],
			["a workspace member installed or removed: objects built", "count", COUNT, undefined, false, 1],
			["heap per held thing over Chord's own", "bytes/op", PER_HOLD, undefined, false, 10],
		]);
	});
});
