// Marks (`marks.ts`, `my-marks.ts`, target §14): a plugin declares its marks (`serveMarks`); a person sets their own on
// a row they are let in on (`MyMarks`), checked against the mark's schema, its fallback deleting the stored row;
// refused alike for a row they aren't let in on and one that doesn't exist, for a mark nobody declares (its plugin
// gone: the rows stay stored) and a value its schema refuses; nobody but a person holds `MyMarks`; a row's marks go
// with the row, a person's with the person; a rising mark (a number's only, else its declaration throws) refuses a
// value below the stored one at the write's turn, also from a set racing a higher one, and stages nothing for an equal
// one.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	isChordError,
	MyMarks,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Source,
	type ThingOrWorkspaceId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveMarks } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingMarks, ThingsStore } from "../../src/things/contract.server.ts";
import { MarkWrites } from "../../src/things/my-marks.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const Pinned = testNames.mark("pinned", bool(), false);
const ReadAt = testNames.mark("read-at", int(), 0);
const Seen = testNames.mark("seen", int({ min: 0 }), 0, { rises: true });
const MARKS_PLUGIN = ids.plugin("roam-test-marks");
const marksFacet = defineFacet((host) => serveMarks(host, [Pinned, ReadAt, Seen]));

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [{ name: MARKS_PLUGIN, facet: marksFacet }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person put into `workspace`; their principal. */
async function person(name: string, workspace?: WorkspaceId): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	if (workspace !== undefined)
		await store.setRole(
			{ workspace, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
			context,
		);
	return { kind: "person", person: id, name };
}

/** Sets a mark as `principal`. */
function set(
	principal: PiRoamPrincipal,
	args: { workspace: WorkspaceId; row: ThingOrWorkspaceId; mark: string; value: unknown },
) {
	return w.host.root(
		async (ctx) => {
			const marks = await ctx.get(MyMarks, {}, { readyTimeout: 500 });
			return marks.set(args, ctx);
		},
		context,
		{ principal },
	);
}

/** The marks on disk. */
const stored = () =>
	w.rows("marks").map((row) => ({
		person: String(row.person),
		row: String(row.row),
		mark: String(row.mark),
		value: JSON.parse(String(row.value)) as unknown,
	}));

describe("a person's marks", () => {
	it("sets a mark on a row they are let in on; its fallback deletes the stored row", async () => {
		const ada = await person("Ada", pi);
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await set(ada, { workspace: pi, row: board, mark: Pinned.name, value: true });
		await set(ada, { workspace: pi, row: pi, mark: ReadAt.name, value: 12 });
		assert.deepEqual(
			stored().sort((a, b) => (a.mark < b.mark ? -1 : 1)),
			[
				{ person: ada.person, row: board, mark: Pinned.name, value: true },
				{ person: ada.person, row: pi, mark: ReadAt.name, value: 12 },
			],
		);
		await set(ada, { workspace: pi, row: board, mark: Pinned.name, value: false });
		assert.deepEqual(
			stored().map(({ mark }) => mark),
			[ReadAt.name],
		);
	});

	it("refuses alike a row they aren't let in on and one that doesn't exist, an undeclared mark, a value its schema refuses", async () => {
		const ada = await person("Ada", pi);
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		// Private: Ada's Editor row in Pi stops there.
		await store.setPrivate({ workspace: team, private: true }, context);
		const notGiven = (error: unknown) => isChordError(error, "forbidden");
		await assert.rejects(set(ada, { workspace: team, row: team, mark: Pinned.name, value: true }), notGiven);
		await assert.rejects(
			set(ada, { workspace: ids.workspace("nowhere"), row: ids.thing("nowhere"), mark: Pinned.name, value: true }),
			notGiven,
		);
		const invalid = (error: unknown) => isChordError(error, "invalid");
		await assert.rejects(set(ada, { workspace: pi, row: pi, mark: "test.nobody", value: true }), invalid);
		await assert.rejects(set(ada, { workspace: pi, row: pi, mark: Pinned.name, value: 3 }), invalid);
		assert.deepEqual(stored(), []);
	});

	it("refuses, where it is registered, a mark whose fallback is no value of its schema", async () => {
		const Rank = testNames.mark("rank", int({ min: 1 }), 0);
		await assert.rejects(
			world(context, [{ name: "roam-test-rank", facet: defineFacet((host) => serveMarks(host, [Rank])) }]),
		);
	});

	it("is a person's object only: the server holds no `MyMarks`", async () => {
		await assert.rejects(set({ kind: "server" }, { workspace: pi, row: pi, mark: Pinned.name, value: true }));
	});

	it("a mark's plugin gone: its rows stay stored, and no write names it", async () => {
		const ada = await person("Ada", pi);
		await set(ada, { workspace: pi, row: pi, mark: Pinned.name, value: true });
		await w.reload(
			MARKS_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await assert.rejects(set(ada, { workspace: pi, row: pi, mark: Pinned.name, value: false }), (error) =>
			isChordError(error, "invalid"),
		);
		assert.equal(stored().length, 1);
	});

	it("go with their row, and with their person", async () => {
		const share: Source = { kind: "thing", thing: ids.thing("share") };
		const id = await store.createPerson({ name: "Kim", madeBy: share }, context);
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: id }, role: "editor", source: share, by: share },
			context,
		);
		const kim = { kind: "person", person: id, name: "Kim" } as const;
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		await set(kim, { workspace: pi, row: board, mark: Pinned.name, value: true });
		await set(kim, { workspace: team, row: team, mark: Pinned.name, value: true });
		await set(kim, { workspace: pi, row: pi, mark: Pinned.name, value: true });
		await store.remove({ workspace: pi, thing: board }, context);
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => Promise.resolve(stored().map(({ row }) => row)),
			(rows) => rows.length === 1 && rows[0] === pi,
		);
		// The share that made Kim goes: Kim with it (nothing else gives her anything), her marks too.
		await store.deleteEverythingFrom({ source: share }, context);
		assert.deepEqual(stored(), []);
	});
});

describe("a mark set at its turn", () => {
	it("is refused when its mark is declared anew between staging and the commit: never a success that stored nothing", async (t) => {
		const ada = await person("Ada", pi);
		const Late = testNames.mark("late", bool(), false);
		// Staged while nobody declares the mark (nothing to write); the mark registered before the commit's check runs.
		const staged = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const original = MarkWrites.prototype.set;
		t.mock.method(
			MarkWrites.prototype,
			"set",
			async function (this: MarkWrites, ...args: Parameters<typeof original>) {
				const done = original.apply(this, args);
				staged.resolve();
				await release.promise;
				return done;
			},
		);
		const setting = Promise.allSettled([set(ada, { workspace: pi, row: pi, mark: Late.name, value: true })]);
		await staged.promise;
		try {
			await w.reload(
				MARKS_PLUGIN,
				context,
				defineFacet((host) => serveMarks(host, [Pinned, ReadAt, Seen, Late])),
			);
			const registry = await w.host.registry(ThingMarks, context);
			await until(registry, (table) => table.has(Late.name), context);
		} finally {
			release.resolve();
		}
		const [done] = await setting;
		assert.equal(done!.status, "rejected");
		assert.equal(stored().filter((row) => row.mark === Late.name).length, 0);
	});

	// A declaration is immutable: the same one registered again means what it meant when the set was staged.
	const replacements = [
		{ by: "another fallback: refused, the stored row kept", next: testNames.mark("pinned", bool(), true) },
		{ by: "the same declaration again: it stands", next: Pinned },
	];
	for (const { by, next } of replacements) {
		it(`spanning its mark's registration replaced by ${by}`, async (t) => {
			const ada = await person("Ada", pi);
			await set(ada, { workspace: pi, row: pi, mark: Pinned.name, value: true });
			const registry = await w.host.registry(ThingMarks, context);
			const before = registry.value.get(Pinned.name);
			const original = MarkWrites.prototype.set;
			t.mock.method(
				MarkWrites.prototype,
				"set",
				async function (this: MarkWrites, ...args: Parameters<typeof original>) {
					const staged = original.apply(this, args);
					// Between staging and the commit: the mark uninstalled with its plugin (the same declaration's
					// case), then registered again, `next`.
					if (next === Pinned) {
						await w.reload(
							MARKS_PLUGIN,
							context,
							defineFacet(() => {}),
						);
						await until(registry, (table) => !table.has(Pinned.name), context);
					}
					await w.reload(
						MARKS_PLUGIN,
						context,
						defineFacet((host) => serveMarks(host, [next, ReadAt, Seen])),
					);
					await until(registry, (table) => table.get(Pinned.name) !== before && table.has(Pinned.name), context);
					return staged;
				},
			);
			// `false` is Pinned's fallback: the set deletes the stored row.
			const [done] = await Promise.allSettled([
				set(ada, { workspace: pi, row: pi, mark: Pinned.name, value: false }),
			]);
			const left = stored().filter((row) => row.mark === Pinned.name).length;
			assert.deepEqual([done!.status, left], next === Pinned ? ["fulfilled", 0] : ["rejected", 1]);
		});
	}
});

describe("a rising mark", () => {
	const seen = () => stored().find((row) => row.mark === Seen.name)?.value;
	/** The refusal of a value below the stored one: `invalid`, told apart by its message key, not its text. */
	const markBelow = (error: unknown) =>
		isChordError(error, "invalid") &&
		(error.details as { message?: { key?: string } } | undefined)?.message?.key === "markBelow";

	it("refuses a value below the stored one, the stored kept; stores a higher one", async () => {
		const ada = await person("Ada", pi);
		await set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 1200 });
		await assert.rejects(set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 900 }), markBelow);
		// Its fallback is below too: a rising mark is never set back to none.
		await assert.rejects(set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 0 }), markBelow);
		assert.equal(seen(), 1200);
		// A value its schema refuses is another refusal: no `markBelow`.
		await assert.rejects(
			set(ada, { workspace: pi, row: pi, mark: Seen.name, value: -1 }),
			(error) => isChordError(error, "invalid") && !markBelow(error),
		);
		await set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 1300 });
		assert.equal(seen(), 1300);
	});

	it("stages nothing for the value stored", async (t) => {
		const ada = await person("Ada", pi);
		await set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 1200 });
		const staged: string[] = [];
		const original = MarkWrites.prototype.set;
		t.mock.method(MarkWrites.prototype, "set", function (this: MarkWrites, ...args: Parameters<typeof original>) {
			const [tx, ...rest] = args;
			const recording = new Proxy(tx, {
				get: (target, name) => {
					const value = Reflect.get(target, name, target);
					if (name === "put" || name === "delete") staged.push(name);
					return typeof value === "function" ? value.bind(target) : value;
				},
			});
			return original.call(this, recording, ...rest);
		});
		await set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 1200 });
		assert.deepEqual(staged, []);
		// Another mark's equal set stages its write (only a rising one may skip it: its stored value only rises).
		await set(ada, { workspace: pi, row: pi, mark: ReadAt.name, value: 5 });
		await set(ada, { workspace: pi, row: pi, mark: ReadAt.name, value: 5 });
		assert.deepEqual(staged, ["put", "put"]);
		assert.equal(seen(), 1200);
	});

	it("is decided at the write's turn: a stale set racing a higher one never lowers it", async () => {
		const ada = await person("Ada", pi);
		await set(ada, { workspace: pi, row: pi, mark: Seen.name, value: 900 });
		for (let round = 0; round < 10; round++) {
			const high = 1000 + round * 10;
			// Both staged over the stored 900; the commit step decides each against what the other left.
			const [up, stale] = await Promise.allSettled([
				set(ada, { workspace: pi, row: pi, mark: Seen.name, value: high }),
				set(ada, { workspace: pi, row: pi, mark: Seen.name, value: high - 5 }),
			]);
			assert.equal(up!.status, "fulfilled");
			assert.equal(seen(), high);
			assert.ok(stale!.status === "fulfilled" || markBelow(stale!.reason));
		}
	});

	it("is a number mark's only: rising on another schema throws at its declaration", () => {
		assert.throws(
			() => testNames.mark("flag", bool(), false, { rises: true }),
			/rises, but its schema is no number's/,
		);
		assert.equal(Seen.rises, true);
		assert.equal(ReadAt.rises, false);
	});
});
