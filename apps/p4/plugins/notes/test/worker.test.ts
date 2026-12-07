// The notes kind's harness part (target §6, §24), as the worker facet contributes it to
// `p4.things.harness-parts`, given the notebooks an agent holds (real references, held as the session's
// worker on a server with the things plugin, `kindServer`): `p4__notes__notes__list` while it holds one, `p4__notes__notes__read` while one
// gives Read (Write includes it, so a ✕ on Read alone takes nothing), `p4__notes__notes__write` while one gives Write, in the
// namespace `p4__notes__notes`; `p4__notes__notes__list` names each notebook with its id and whether the agent may read and write it;
// `p4__notes__notes__read` answers a page in the notebook's order, saying it, and asks to start over when the order changed since
// its cursor; it reads now, so the agent's own reference keeps its pages; `p4__notes__notes__write` adds, edits, removes and sets
// the order, refused where Write is not given (also when taken back after the tools were offered) and for an id that is
// no notebook of the agent's.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { HarnessPart, HeldThing } from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { type KindServer, kindServer, runTool, toolNames } from "../../things/test/kind-server.ts";
import { ThingHarnessParts } from "../../things/thing-harness.ts";
import { type NotebookId, NotesKind } from "../contract.ts";
import notesServer from "../server.ts";

/** The notes plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The session's agent as a party: a tick withheld from it by name applies by every route (item 106). */
const AGENT_PARTY = { kind: "agent", session: ids.session("s1") } as const;

let n: KindServer<typeof NotesKind>;
let s1: WorkspaceId;

beforeEach(async () => {
	n = await kindServer({ name: "p4.notes", root: ROOT, server: notesServer }, NotesKind, context);
	s1 = await n.workspace(ids.session("s1"));
});

afterEach(() => n.close());

/** Runs `fn` with s1's agent holding notebooks `things` there: the part given for them, and the held things. */
const giving = <T>(
	things: readonly NotebookId[],
	fn: (part: HarnessPart, ctx: Ctx<P4Principal>, held: readonly HeldThing<typeof NotesKind>[]) => Promise<T>,
) => n.giving({ session: ids.session("s1"), workspace: s1 }, things, fn);

/** `p4__notes__notes__read` of `notebook` from the start or `after`, parsed. */
const reader = (part: HarnessPart, notebook: NotebookId) => async (after?: string) =>
	JSON.parse(
		await runTool(part, "p4__notes__notes__read", { notebook, ...(after === undefined ? {} : { after }) }, context),
	);

describe("the notes kind's harness part", () => {
	it("is the worker facet's one part, for the notes kind, with its namespace's description", async () => {
		const contributed = (await n.worker(ids.session("s1"))).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[NotesKind.name],
		);
		await giving([], async (part) => {
			assert.equal(part.description, "Notebooks: lists of notes everyone here sees.");
			assert.deepEqual(toolNames(part), []);
		});
	});

	it("offers p4__notes__notes__read with Read, which Write includes, and p4__notes__notes__write only with Write, and lists which", async () => {
		const [plan, log, box] = [await n.thingIn(s1, "Plan"), await n.thingIn(s1, "Log"), await n.thingIn(s1, "Box")];
		// A Viewer row on the plan: Read only; Participant on the box: Write, which gives Read.
		await n.role(s1, plan, AGENT_PARTY, "viewer");
		await n.role(s1, box, AGENT_PARTY, "participant");
		await giving([plan, log, box], async (part) => {
			assert.deepEqual(toolNames(part), [
				"p4__notes__notes__list",
				"p4__notes__notes__read",
				"p4__notes__notes__write",
			]);
			assert.deepEqual(JSON.parse(await runTool(part, "p4__notes__notes__list", {}, context)), [
				{ notebook: plan, name: "Plan", read: true, write: false },
				{ notebook: log, name: "Log", read: true, write: true },
				{ notebook: box, name: "Box", read: true, write: true },
			]);
		});
		await giving([plan], async (part) =>
			assert.deepEqual(toolNames(part), ["p4__notes__notes__list", "p4__notes__notes__read"]),
		);
		await giving([box], async (part) => {
			assert.deepEqual(toolNames(part), [
				"p4__notes__notes__list",
				"p4__notes__notes__read",
				"p4__notes__notes__write",
			]);
			await runTool(
				part,
				"p4__notes__notes__write",
				{ notebook: box, change: { kind: "add", text: "in the box" } },
				context,
			);
			const { rows } = await reader(part, box)();
			assert.deepEqual(
				rows.map(({ text }: { text: string }) => text),
				["in the box"],
			);
		});
	});

	it("adds, edits and removes notes, and reads them a page at a time; the agent's hold stays", async () => {
		const log = await n.thingIn(s1, "Log");
		const ann = await n.person("Ann", s1);
		await n.holding(ann, s1, log, async (notes, ctx) => {
			for (let i = 0; i < 60; i++) await notes.add!({ text: `old ${i}` }, ctx);
		});
		await giving([log], async (part, ctx, [held]) => {
			const added = await runTool(
				part,
				"p4__notes__notes__write",
				{ notebook: log, change: { kind: "add", text: "first" } },
				context,
			);
			const { note } = JSON.parse(added) as { note: string };
			assert.equal(typeof note, "string", added);
			await runTool(
				part,
				"p4__notes__notes__write",
				{ notebook: log, change: { kind: "edit", note, text: "edited" } },
				context,
			);
			const read = reader(part, log);
			await until(held!.ref.list!, (list) => list.rows[0]?.text === "edited", within("the edit held", ctx));
			const holds = held!.ref.list!.value.rows.length;
			const first = await read();
			const { note: latest, text, author } = first.rows[0];
			assert.deepEqual([latest, text, author], [note, "edited", { kind: "agent", session: "s1" }]);
			assert.deepEqual(first.rows[1].author, { kind: "person", person: ann.person, name: "Ann" });
			const second = await read(first.next);
			assert.deepEqual([first.rows.length, second.rows.length, second.next], [50, 11, undefined]);
			// Read again and again: each read is its own; what the agent holds keeps its first page.
			assert.equal((await read(first.next)).rows.length, 11);
			assert.equal((await read()).rows.length, 50);
			assert.deepEqual([holds, held!.ref.list!.value.rows.length], [51, 51]);
			assert.equal(
				await runTool(
					part,
					"p4__notes__notes__write",
					{ notebook: log, change: { kind: "remove", note } },
					context,
				),
				"{}",
			);
			assert.notEqual((await read()).rows[0].note, note);
		});
	});

	it("reads in the notebook's order, says it with each page, and asks to start over once it changed", async () => {
		const log = await n.thingIn(s1, "Log");
		const ann = await n.person("Ann", s1);
		await n.holding(ann, s1, log, async (notes, ctx) => {
			for (let i = 0; i < 60; i++) await notes.add!({ text: `n${i}` }, ctx);
		});
		await giving([log], async (part) => {
			const read = reader(part, log);
			const first = await read();
			assert.deepEqual([first.order, first.rows[0].text], ["newest", "n59"]);
			assert.equal(
				await runTool(
					part,
					"p4__notes__notes__write",
					{ notebook: log, change: { kind: "order", order: "oldest" } },
					context,
				),
				"{}",
			);
			await assert.rejects(read(first.next), /the notebook's order changed; read again from the start/);
			const again = await read();
			assert.deepEqual([again.order, again.rows[0].text], ["oldest", "n0"]);
			assert.deepEqual(
				(await read(again.next)).rows.map(({ text }: { text: string }) => text),
				["n50", "n51", "n52", "n53", "n54", "n55", "n56", "n57", "n58", "n59"],
			);
		});
	});

	it("refuses to write where Write is not given, also when taken back after offering", async () => {
		const [plan, log] = [await n.thingIn(s1, "Plan"), await n.thingIn(s1, "Log")];
		await n.role(s1, plan, AGENT_PARTY, "viewer");
		await giving([plan, log], async (part, ctx, held) => {
			const add = { kind: "add", text: "a note" };
			await assert.rejects(
				runTool(part, "p4__notes__notes__write", { notebook: plan, change: add }, context),
				/you have no notebook .* you may write/,
			);
			await n.role(s1, log, AGENT_PARTY, "viewer");
			const { ref } = held[1]!;
			await until(ref.state, () => ref.add === undefined, within("Write taken back", ctx));
			await assert.rejects(
				runTool(part, "p4__notes__notes__write", { notebook: log, change: add }, context),
				/may not write/,
			);
		});
	});

	it("refuses to read where the agents' None row on it lands after offering", async () => {
		const log = await n.thingIn(s1, "Log");
		await n.role(s1, log, AGENT_PARTY, "viewer");
		await giving([log], async (part, ctx, [held]) => {
			await n.role(s1, log, AGENT_PARTY, "none");
			// No role left: no longer let in. Its last grant still has Read; the read through it is refused.
			await until(held!.ref.state, (state) => state.kind === "failed", within("Read taken back", ctx));
			await assert.rejects(reader(part, log)(), { code: "forbidden" });
		});
	});

	it("refuses an id that is no notebook of the agent's", async () => {
		const plan = await n.thingIn(s1, "Plan");
		const elsewhere = await n.thingIn(n.pi, "Elsewhere");
		await giving([plan], async (part) => {
			for (const notebook of ["nb9", elsewhere]) {
				await assert.rejects(
					runTool(part, "p4__notes__notes__read", { notebook }, context),
					/you have no notebook/,
				);
				await assert.rejects(
					runTool(part, "p4__notes__notes__write", { notebook, change: { kind: "add", text: "x" } }, context),
					/you have no notebook/,
				);
			}
		});
	});
});
