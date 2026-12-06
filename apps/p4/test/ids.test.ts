// The typed ids (`/v1`'s brands, target §2 "Typed ids"): what the compiler refuses, checked with `@ts-expect-error`
// (an unused one fails `npm run check`), and what `idOf` and the tests' `ids` do at run time. A brand is a type only:
// every value here is the text it was made from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Brand,
	type IdOf,
	type IdOfEither,
	idOf,
	int,
	type KindName,
	method,
	obj,
	type PluginName,
	plugin,
	type SessionId,
	type Source,
	type Static,
	str,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { useThing } from "@earendil-works/p4/v1/web";
import { type AgentMade, type HarnessSession, makeAsAgent } from "@earendil-works/p4/v1/worker";
import type { EntryId } from "@earendil-works/pi-durable";

const testNames = plugin("test");

const Gauge = testNames.interface("gauge", { version: 1, methods: { read: method(undefined, str()) }, ticks: {} });
const Meter = testNames.thing("meter", { version: 1, implements: Gauge, makers: "anyone", ticks: {} });
const Note = testNames.thing("note", { version: 1, makers: "anyone", ticks: {} });

/** Takes a thing of `Gauge` (any kind implementing it). */
const readGauge = (thing: IdOf<typeof Gauge>) => thing;

/** Takes any thing, and any workspace. */
const anyThing = (thing: ThingId) => thing;
const anyWorkspace = (workspace: WorkspaceId) => workspace;
const aSession = (session: SessionId) => session;

describe("typed ids", () => {
	it("the compiler refuses an id where another belongs (type checks; never run)", () => {
		const check = () => {
			const workspace = ids.workspace("w");
			const session = ids.session("s");
			const meter = ids.thing("m", Meter);
			const note = ids.thing("n", Note);
			useThing(Meter, workspace, meter);
			// @ts-expect-error a swapped workspace and thing
			useThing(Meter, meter, workspace);
			// @ts-expect-error another kind's thing
			useThing(Meter, workspace, note);
			// @ts-expect-error a thing of any kind where one of `Meter` belongs
			useThing(Meter, workspace, ids.thing("t"));
			// @ts-expect-error a thing of any kind where one of `Note` (implementing no interface) belongs
			useThing(Note, workspace, ids.thing("t"));
			// A kind's thing passes as a thing and as its interface's thing, not as another interface's.
			anyThing(meter);
			readGauge(meter);
			// @ts-expect-error `Note` implements no `Gauge`
			readGauge(note);
			// A session is a workspace; a workspace is no session, and no thing.
			anyWorkspace(session);
			// @ts-expect-error a workspace where a session belongs
			aSession(workspace);
			// @ts-expect-error a workspace where a thing belongs
			anyThing(workspace);
			// @ts-expect-error a literal where an id belongs
			anyWorkspace("w");
		};
		assert.equal(typeof check, "function");
	});

	it("an id of a union of kinds is either kind's, never both (type checks; never run)", () => {
		const check = (pick: typeof Meter | typeof Note, row: { thing: ThingId; kind: KindName }) => {
			const either = idOf(pick, row);
			if (either === undefined) return;
			const asUnion: IdOfEither<typeof Meter | typeof Note> = either;
			// @ts-expect-error the row may be a note's: not a meter's for sure
			const meter: IdOf<typeof Meter> = either;
			return [asUnion, meter];
		};
		assert.equal(typeof check, "function");
	});

	it("a worker's held things and an agent's make of a union of kinds are either kind's (type checks; never run)", () => {
		const check = async (
			pick: typeof Meter | typeof Note,
			session: HarnessSession,
			args: Parameters<typeof makeAsAgent>,
		) => {
			const held = session.things(pick)[0]!.thing;
			// @ts-expect-error a held thing of either kind is not a meter for sure
			const heldMeter: IdOf<typeof Meter> = held;
			const made = await makeAsAgent(args[0], args[1], pick, args[3], args[4]);
			// @ts-expect-error a thing made of either kind is not a meter for sure
			const madeMeter: IdOf<typeof Meter> = made.thing;
			const either: IdOfEither<typeof Meter | typeof Note>[] = [held, made.thing];
			return [heldMeter, madeMeter, either];
		};
		assert.equal(typeof check, "function");
	});

	it("a plugin's name, a plugin's own brand and an agent's make keep their types (type checks; never run)", () => {
		const check = (made: AgentMade<typeof Meter>, source: Extract<Source, { kind: "plugin" }>) => {
			const workspace = ids.workspace("w");
			// @ts-expect-error a workspace is no plugin's name
			const wrong: Source = { kind: "plugin", plugin: workspace };
			const plugin: PluginName = source.plugin;
			// The make's id and its held thing's are the same new thing of `Meter`.
			const meters: IdOf<typeof Meter>[] = [made.thing, made.held.thing];
			// Two plugins' brands are told apart by their names (`<plugin>.<noun>`), so one's id is not the other's.
			type BackupDevice = Brand<string, "@earendil-works/p4-backup.device">;
			type OauthDevice = Brand<string, "@earendil-works/p4-providers.device">;
			const device = "d" as OauthDevice;
			// @ts-expect-error a providers device id where backup's belongs
			const backup: BackupDevice = device;
			return [wrong, plugin, meters, backup];
		};
		assert.equal(typeof check, "function");
	});

	it("`idOf` narrows a row's thing by its kind or its kind's interface, else none", () => {
		const row = { thing: ids.thing("m"), kind: Meter.name, implements: Gauge.name };
		const meter: IdOf<typeof Meter> | undefined = idOf(Meter, row);
		const gauge: IdOf<typeof Gauge> | undefined = idOf(Gauge, row);
		assert.deepEqual([meter, gauge, idOf(Note, row)], ["m", "m", undefined]);
	});

	it("a schema of a Durable id reads back as that id (another library's brand fits Chord's helpers)", () => {
		const Entries = obj({ min: int<EntryId>({ min: 1 }) });
		const row: Static<typeof Entries> = { min: ids.entry(3) };
		const entry: EntryId = row.min;
		// @ts-expect-error a plain number where an entry's id belongs
		const plain: Static<typeof Entries> = { min: 3 };
		assert.deepEqual([entry, plain.min], [3, 3]);
	});

	it("the tests' `ids` answer the text they were given", () => {
		assert.deepEqual(
			[ids.workspace("w"), ids.session("s"), ids.thing("t"), ids.thing("m", Meter), ids.epochMs(5), ids.view("a.b")],
			["w", "s", "t", "m", 5, "a.b"],
		);
	});
});
