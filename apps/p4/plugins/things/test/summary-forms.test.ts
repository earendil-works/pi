// Each kind's summary in use (`summary-forms.ts`, target §14): judged at every registration against the form recorded
// for the kind (its version and its schema's fingerprint), across reloads and restarts: the same shape built anew
// follows, a changed shape at the same version and a lower version are refused and reported (the one before stays,
// none after a restart or a reload of the store), a higher version is recorded and migrates the rows.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineSummary,
	defineThing,
	defineWorkspace,
	type Facet,
	int,
	isChordError,
	obj,
	type P4Principal,
	type Schema,
	str,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things, thingServer, workspaceServer } from "@earendil-works/p4/v1/server";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { THINGS, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const PLUGIN = "p4-test-summary-forms";
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A session's shape whose summary is declared anew by each call, as a re-imported module declares it. */
const chat = (schema: Schema = obj({ turns: int() }), version = 1, migrate?: (old: unknown) => never) =>
	defineWorkspace("test.form-chat", {
		leaf: true,
		makers: "anyone",
		input: obj({}),
		summary: defineSummary({ version, schema, fields: [], migrate }),
	});

/** A thing kind whose summary is declared anew by each call. */
const note = (schema: Schema = obj({ title: str() })) =>
	defineThing("test.form-note", {
		version: 1,
		makers: "anyone",
		ticks: { read: { label: label("read") } },
		summary: defineSummary({ version: 1, schema, fields: [] }),
	});

/** The plugin serving `workspace` and `thing`. */
const facet = (workspace = chat(), thing = note()): Facet<P4Principal> =>
	defineFacet((host) => {
		thingServer(host, thing, { implement: () => ({}) });
		workspaceServer(host, workspace, {});
	});

/** A world with the plugin (`at`: a restart on that file), its store and the things object. */
async function opened(at?: string, plugin = facet()) {
	const w = await world(context, [{ name: PLUGIN, facet: plugin }], { at });
	const store = await w.host.get(ThingsStore, {}, context);
	const things = await w.host.get(Things, {}, context);
	const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	return { w, store, things, pi };
}

/** The reports so far that name a refused summary. */
function refusals(reported: ReturnType<typeof mockErrors>): string[] {
	return reported.mock.calls.map((call) => String(call.arguments[0])).filter((text) => text.includes("is refused"));
}

const mockErrors = (t: TestContext) => t.mock.method(console, "error", () => {});

/** Rejects with `invalid`. */
const refused = (call: Promise<unknown>) => assert.rejects(call, (error) => isChordError(error, "invalid"));

/** Waits until a refusal naming `kind` was reported. */
const refusalOf = (reported: ReturnType<typeof mockErrors>, kind: string) =>
	eventually(
		() => Promise.resolve(refusals(reported).filter((text) => text.includes(kind))),
		(found) => found.length > 0,
	);

describe("a kind's summary in use", () => {
	it("follows a reload that declares the same shape anew; refuses a changed shape at the same version", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		const reported = mockErrors(t);
		await w.reload(PLUGIN, context, facet(chat(), note()));
		await setRowFacts(things, Chat, { row, summary: { turns: 5 } }, context);
		assert.deepEqual(refusals(reported), []);
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }))));
		await refusalOf(reported, "test.form-chat");
		assert.ok(refusals(reported)[0]!.includes("the one before stays"));
		await setRowFacts(things, Chat, { row, summary: { turns: 6 } }, context);
		await refused(setRowFacts(things, Chat, { row, summary: { words: 6 } as never }, context));
		// A higher version follows, once the store has its registration.
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }), 2, () => ({ words: 0 }) as never)));
		await eventually(
			() =>
				setRowFacts(things, Chat, { row, summary: { words: 7 } as never }, context).then(
					() => true,
					() => false,
				),
			(set) => set,
		);
	});

	it("keeps a refusal when the store reloads and the refused kind stays installed: it has none", async (t) => {
		const { w, store, things, pi } = await opened();
		t.after(() => w.close(context));
		const Chat = chat();
		const row = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row, summary: { turns: 1 } }, context);
		const reported = mockErrors(t);
		await w.reload(PLUGIN, context, facet(chat(obj({ words: int() }))));
		await refusalOf(reported, "test.form-chat");
		await w.reload(THINGS.name, context);
		await eventually(
			() => Promise.resolve(refusals(reported).filter((text) => text.includes("it has none"))),
			(found) => found.length > 0,
		);
		await refused(setRowFacts(things, Chat, { row, summary: { words: 7 } as never }, context));
		assert.deepEqual(
			w
				.rows("workspaces")
				.filter((r) => r.workspace === row)
				.map((r) => [String(r.summary), Number(r.summaryVersion)]),
			[['{"turns":1}', 1]],
		);
	});

	it("across a restart: a changed shape at the same version is refused, a lower version too, a higher one migrates", async (t) => {
		const first = await opened();
		const Chat = chat();
		const row = await first.store.makeWorkspace(
			{ kind: Chat.name, workspace: first.pi, name: "c", input: {}, by: BY },
			context,
		);
		await setRowFacts(first.things, Chat, { row, summary: { turns: 3 } }, context);
		const thing = await first.store.make(
			{ kind: note().name, workspace: first.pi, name: "n", input: {}, by: BY },
			context,
		);
		await setRowFacts(first.things, note(), { row: thing, summary: { title: "t" } }, context);
		await first.w.stop(context);
		const reported = mockErrors(t);

		const second = await opened(first.w.path, facet(chat(obj({ words: int() })), note(obj({ name: str() }))));
		await refusalOf(reported, "test.form-chat");
		await refusalOf(reported, "test.form-note");
		await refused(setRowFacts(second.things, Chat, { row, summary: { words: 1 } as never }, context));
		await refused(setRowFacts(second.things, note(), { row: thing, summary: { name: "n" } as never }, context));
		await second.w.stop(context);

		const turnsToWords = (old: unknown) => ({ words: (old as { turns: number }).turns * 10 }) as never;
		const third = await opened(first.w.path, facet(chat(obj({ words: int() }), 2, turnsToWords)));
		await eventually(
			() => Promise.resolve(third.w.rows("workspaces").find((r) => r.workspace === row)!),
			(r) => Number(r.summaryVersion) === 2,
		);
		assert.equal(String(third.w.rows("workspaces").find((r) => r.workspace === row)!.summary), '{"words":30}');
		await third.w.stop(context);

		const fourth = await opened(first.w.path, facet(chat()));
		t.after(async () => {
			await fourth.w.close(context);
			await first.w.close(context);
		});
		await eventually(
			() => Promise.resolve(refusals(reported).filter((text) => text.includes("version goes down"))),
			(found) => found.length > 0,
		);
		await refused(setRowFacts(fourth.things, Chat, { row, summary: { turns: 1 } }, context));
	});
});
