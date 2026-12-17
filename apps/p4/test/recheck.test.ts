// Check again on one folder (`src/recheck.ts`) over judged rows and a stand-in apply path: a folder claiming a name is
// that name's scope, one claiming none its own, a shadowed one refused, one not listed `gone`; a name a kind runs at another
// folder refused `moved`, two claimants `ambiguous`, nothing applied; the targeted apply takes exactly the scope's
// Chord names, recorded as a recheck; and its capture, checked on the discovery the apply judges, refuses it `moved`
// when the folders moved meanwhile (the selection's refusal, carried by the apply's rejection), else stands.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT as context, type PluginName, type PluginPath } from "@earendil-works/p4/v1";
import type { AppliedIdentity } from "../src/applied-plugins.ts";
import type { AppliedRollout } from "../src/applying.ts";
import { CaptureMoved, capturedIn, changedIdentity, targetWords } from "../src/captured-identity.ts";
import type { Loaded } from "../src/plugin-changes.ts";
import { pluginRows } from "../src/plugin-rows.ts";
import type { SelectionSnapshot } from "../src/plugin-selection.ts";
import { recheck } from "../src/recheck.ts";
import { type Folder, running, snapshotOf } from "./judged-rows.ts";

const X = "acme.x" as PluginName;

/** What the stand-in apply path saw: the scope recorded, the Chord names taken, the moved target on `next`. */
type Seen = { scope?: unknown; taken?: string[]; captured?: string | undefined };

/**
 * The queue's view of `folders` judged now, `applied` running, and an apply path whose discovery judges `next` (the
 * folders as the apply's discovery finds them; `folders` by default): it checks the capture as the selection's hook
 * does, rejecting with `CaptureMoved` where it says the folders moved.
 */
function loadedOf(folders: readonly Folder[], applied: AppliedIdentity, seen: Seen, next = folders): Loaded {
	const now = snapshotOf(folders);
	const later: SelectionSnapshot = snapshotOf(next);
	const all = ["a", "b", "c", "z", "o", "s", "polls"];
	return {
		applying: {
			apply: () => assert.fail("no full apply"),
			applyOnly: async (scope, taken, ctx: Context): Promise<AppliedRollout> => {
				seen.scope = scope;
				seen.taken = all.filter(taken);
				// As the selection's hook judges the capture: by the fresh discovery's claims alone.
				const identity = capturedIn(ctx);
				const changed =
					identity === undefined ? undefined : changedIdentity(identity, pluginRows(later, { kinds: {} }));
				seen.captured = changed === undefined ? undefined : targetWords(changed);
				if (seen.captured !== undefined)
					throw new Error("discovery failed", { cause: new CaptureMoved(seen.captured) });
				// Only `record.seq` is read of the rollout here, and `#pay` is the queue's.
				return { record: { seq: 7 } } as AppliedRollout;
			},
		},
		applied: { value: applied },
		rows: () => pluginRows(now, applied),
		selection: {
			inputs: { denied: new Map(), file: { off: new Map(), on: new Map() }, switches: new Map() },
			switched: () => {},
			filed: () => {},
		},
		write: async () => {},
	};
}

const key = (plugin: string, root = "/own") => ({ plugin: plugin as PluginPath, root });

describe("Check again", () => {
	it("takes a chosen folder's name scope, recorded as a recheck of the name, and answers the record's number", async () => {
		const seen: Seen = {};
		const { answer } = await recheck(
			key("a"),
			loadedOf([{ name: "a", root: "/own", claims: X }], running(), seen),
			context,
		);
		assert.deepEqual(answer, { kind: "applied", seq: 7 });
		assert.deepEqual(seen.scope, { kind: "recheck", plugins: [X] });
		assert.deepEqual(seen.taken, ["a"]);
		assert.equal(seen.captured, undefined, "nothing moved");
	});

	it("takes a folder claiming no name alone, recorded with no name", async () => {
		const seen: Seen = {};
		const folders: Folder[] = [{ name: "a", root: "/own", claims: undefined }];
		const { answer } = await recheck(key("a"), loadedOf(folders, running(), seen), context);
		assert.equal(answer.kind, "applied");
		assert.deepEqual(seen.scope, { kind: "recheck", plugins: [] });
		assert.deepEqual(seen.taken, ["a"]);
	});

	it("refuses a folder no longer listed, a shadowed copy, a moved name and two claimants, nothing applied", async () => {
		const seen: Seen = {};
		const said = async (folders: Folder[], applied: AppliedIdentity, at = key("a")) =>
			(await recheck(at, loadedOf(folders, applied, seen), context)).answer;
		assert.deepEqual(await said([], running()), { kind: "refused", why: "gone", plugins: ["a"] });
		const layered: Folder[] = [
			{ name: "o", root: "/own", claims: X, layer: "own" },
			{ name: "s", root: "/shared", claims: X, layer: "shared" },
		];
		assert.equal((await said(layered, running(), key("s", "/shared"))).kind, "refused");
		assert.deepEqual(await said([{ name: "a", root: "/own", claims: X }], running(["z", "/own", X])), {
			kind: "refused",
			why: "moved",
			plugins: ["a", "z"],
		});
		const two: Folder[] = [
			{ name: "a", root: "/own", claims: X },
			{ name: "b", root: "/own", claims: X },
		];
		assert.equal((await said(two, running())).kind, "refused");
		assert.equal(seen.scope, undefined, "no apply ran");
	});

	it("is refused moved when the apply's discovery finds the folders moved since the capture", async () => {
		const seen: Seen = {};
		// a holds X when checked; by the apply's discovery a folder b claims X too.
		const moved: Folder[] = [
			{ name: "a", root: "/own", claims: X },
			{ name: "b", root: "/own", claims: X },
		];
		const loaded = loadedOf([{ name: "a", root: "/own", claims: X }], running(), seen, moved);
		const { answer, rollout } = await recheck(key("a"), loaded, context);
		assert.deepEqual(answer, { kind: "refused", why: "moved", plugins: ["a"] });
		assert.equal(rollout, undefined);
		assert.equal(seen.captured, "acme.x", "the target that moved");
	});
});
