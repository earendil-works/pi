// The lines `Workspace` follows (`line-infos.ts`), in their two parts: a held line's change told in its commit to the
// followers of the part it changed (`info`: name, kind, parent, Opens with, the defaults; `activity`: the row's facts),
// a change of nothing a part shows told to none of its followers, a kind's summary in use changed tells only the
// activity followers of that kind's workspaces, and a follower let go of is told nothing more and kept by nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { LineInfos } from "../../src/things/line-infos.ts";
import { collected } from "../until.ts";
import { probe } from "./world-probe.ts";

/** An observer counting what it was told, and the last value. */
function observer() {
	const seen = { told: 0, value: undefined as unknown };
	return {
		seen,
		advance: (call: { readonly kind: string; readonly value?: unknown }) => {
			if (call.kind !== "value") return;
			seen.told++;
			seen.value = call.value;
		},
		end: () => {},
	};
}

describe("a followed line", () => {
	it("tells `info`'s followers a change of what it shows in its commit, and nothing for anything else", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
		});
		const seen = observer();
		const held = (await world.attachLine(ids.workspace("a"), seen))!;
		assert.equal((held.value as { name: string }).name, "a");
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { name: "A" }));
		assert.deepEqual([seen.seen.told, (seen.seen.value as { name: string }).name], [1, "A"]);
		// Its row's facts, its maker and when it was made: nothing `info` shows.
		await write((tx) =>
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("a") },
				{ touchedAt: ids.epochMs(42), attention: "working", madeAt: ids.epochMs(7) },
			),
		);
		assert.equal(seen.seen.told, 1);
		held.detach();
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { name: "After" }));
		assert.equal(seen.seen.told, 1);
	});

	it("tells `activity`'s followers a change of the row's facts in its commit, and nothing for a rename", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
		});
		const seen = observer();
		const held = (await world.attachActivity(ids.workspace("a"), seen))!;
		assert.deepEqual(held.value, { touchedAt: 0, attention: "none", summary: null });
		await write((tx) =>
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("a") },
				{ touchedAt: ids.epochMs(42), attention: "working" },
			),
		);
		const told = seen.seen.value as { touchedAt: EpochMs; attention: string };
		assert.deepEqual([seen.seen.told, told.touchedAt, told.attention], [1, 42, "working"]);
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { name: "A", madeAt: ids.epochMs(7) }),
		);
		assert.equal(seen.seen.told, 1);
		held.detach();
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { attention: "none" }));
		assert.equal(seen.seen.told, 1);
	});

	it("tells the activity followers of a kind's workspaces when its summary in use changed, and no one else", async (t) => {
		const { put, write, caches, summaries } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("a")));
		const infos = new LineInfos(caches, summaries, context);
		const info = observer();
		const activity = observer();
		infos.attachInfo(ids.workspace("a"), info);
		infos.attachActivity(ids.workspace("a"), activity);
		infos.resummarized([ids.kind("test.other")]);
		assert.deepEqual([info.seen.told, activity.seen.told], [0, 0]);
		infos.resummarized([ids.kind("test.area")]);
		assert.deepEqual([info.seen.told, activity.seen.told], [0, 1]);
	});

	it("keeps no follower it was let go of, of either part", async (t) => {
		const { put, write, caches, summaries } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("a")));
		const infos = new LineInfos(caches, summaries, context);
		const refs = (() => {
			const info = observer();
			const activity = observer();
			infos.attachInfo(ids.workspace("a"), info).detach();
			infos.attachActivity(ids.workspace("a"), activity).detach();
			return [new WeakRef(info), new WeakRef(activity)];
		})();
		assert.ok(await collected(refs));
	});
});
