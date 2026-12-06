// The lines `Workspace.info` follows (`line-infos.ts`): a held line's change told in its commit, a change of nothing
// `info` shows told nothing, a kind's summary in use changed tells only the holders of that kind's workspaces, and a
// holder let go of is told nothing more and kept by nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected } from "../../../test/until.ts";
import { LineInfos } from "../line-infos.ts";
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
	it("is told a change of what `info` shows in its commit, and nothing for anything else", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
		});
		const seen = observer();
		const held = (await world.attachLine(ids.workspace("a"), seen))!;
		assert.equal((held.value as { name: string }).name, "a");
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { touchedAt: ids.epochMs(42), name: "A" }),
		);
		assert.deepEqual([seen.seen.told, (seen.seen.value as { touchedAt: EpochMs }).touchedAt], [1, 42]);
		// Its maker and when it was made: nothing `info` shows.
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { madeAt: ids.epochMs(7) }));
		assert.equal(seen.seen.told, 1);
		held.detach();
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { name: "After" }));
		assert.equal(seen.seen.told, 1);
	});

	it("tells the holders of a kind's workspaces when its summary in use changed, and no one else", async (t) => {
		const { put, write, caches, summaries } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("a")));
		const infos = new LineInfos(caches, summaries, context);
		const seen = observer();
		infos.attach(ids.workspace("a"), seen);
		infos.resummarized([ids.kind("test.other")]);
		assert.equal(seen.seen.told, 0);
		infos.resummarized([ids.kind("@earendil-works/p4-things.plain")]);
		assert.equal(seen.seen.told, 1);
	});

	it("keeps no holder it was let go of", async (t) => {
		const { put, write, caches, summaries } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("a")));
		const infos = new LineInfos(caches, summaries, context);
		const ref = (() => {
			const seen = observer();
			infos.attach(ids.workspace("a"), seen).detach();
			return new WeakRef(seen);
		})();
		assert.ok(await collected([ref]));
	});
});
