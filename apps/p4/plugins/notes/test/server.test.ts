// The notes plugin on the server (`kindServer`: its server facet beside the things plugin's), target §24: the kind
// (registered by its plugin, made by anyone; a make's first note written by `making` as
// `callerOf(by)`, its input checked; its notes dropped when the notebook goes with its last link, also when its
// `deleted` runs again), who gets what (a person put in and the session's agent get Read and Write from the default
// grants; Read alone leaves a reader with no add box; Write includes Read, so ✕ on Read alone leaves it in effect and ✕
// on both denies; the owner gets both without being put in; withheld or removed live, on the same hold; hidden in a
// workspace, denied there), notes keyed by the notebook (the same in every workspace it is linked in), authors as the
// admission says with persons' names read by id (up to 1,000 distinct authors, past that by id), edits and removals,
// refusals, each caller's pages (its own Chord list: the newest 50, 50 more with `more`, older ones reachable after
// removals, new and edited notes on top, kept across a reload), a page read now (`page`, its cursor naming its order),
// its order (`newest` while none was set; `setOrder` restarts every open list; it goes with the notebook), the counted
// cost of a note, a released notebook collected, and a write landing after its notebook went (target §22: a call that
// wrote before the removal is spared, and its later write is removed by the run again after it; one that had not
// written is refused, its write cancelled; a reload while such a call is parked leaves nothing).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetHost,
	type P4Principal,
	type PersonId,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	type KindServer,
	kindServer,
	owner as machineOwner,
	refused,
	within,
} from "@earendil-works/p4/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { BY, kindServerOn, type Person } from "../../../test/things/kind-server.ts";
import { collected, eventually } from "../../../test/until.ts";
import { type NotebookId, NotesKind } from "../contract.ts";
import notesServer from "../server.ts";
import { NotesStore } from "../store.ts";

/** The things layer's counter of a cleanup run again because a call ran beside it (performance.md, "Counting work"). */
const CLEANUP_RERUNS = "pi.things.cleanup-reruns";

/** The notes plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The notes plugin's name. */
const NOTES = "pi.notes";

/** The session's agent of workspace `s1`. */
const AGENT: P4Principal = { kind: "worker", session: ids.session("s1") };

/** What Read grants: the tick and the members it gives. */
const READ = ["list", "more", "order", "page", "read"];

/** What Write grants: the tick and the members it gives. */
const WRITE = ["add", "edit", "remove", "setOrder", "write"];

let n: KindServer<typeof NotesKind>;

beforeEach(async () => {
	n = await kindServer({ name: NOTES, root: ROOT, server: notesServer }, NotesKind, context);
});

afterEach(() => n.close());

/** The texts of `notes`' loaded notes, in order. */
const texts = (notes: Reference<typeof NotesKind.contract>) => notes.list!.value.rows.map(({ text }) => text);

/** `count` notes' texts as `fill` writes them, the last written first. */
const newestFirst = (count: number) => Array.from({ length: count }, (_, i) => `n${count - 1 - i}`);

/** Adds `count` notes `n0`, `n1`, … to `thing` in Pi as `who`. */
async function fill(who: Person, thing: NotebookId, count: number): Promise<void> {
	await n.holding(who, n.pi, thing, async (notes, ctx) => {
		for (let i = 0; i < count; i++) await notes.add!({ text: `n${i}` }, ctx);
	});
}

/** Notebook `notebook`'s stored notes, newest first, read from the store. */
async function stored(notebook: NotebookId) {
	const store = await n.host.get(NotesStore, {}, context);
	return (await store.notes.ofNotebook.page({ notebook, order: "newest" }, 100, context)).items;
}

describe("the kind", () => {
	it("is registered by the notes plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(NotesKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[NOTES, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("names a notebook by its thing and follows a rename on the same hold", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi, "Plan");
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			assert.equal(notes.name.value, "Plan");
			await n.things.rename({ thing: notebook, name: "Ideas" }, context);
			await until(notes.name, (name) => name === "Ideas", within("the new name", ctx));
		});
	});

	it("writes a make's first note before the commit, by `callerOf(by)`; refuses an input outside its schema", async () => {
		const ann = await n.person("Ann");
		const by = { kind: "person", person: ann.person } as const;
		const { thing: notebook } = await makeThing(
			await n.host.get(Things, {}, context),
			NotesKind,
			{ workspace: n.pi, name: "Picnic", input: { text: "Blanket" }, by },
			context,
		);
		assert.deepEqual(
			(await stored(notebook)).map(({ text, author }) => [text, author]),
			[["Blanket", by]],
		);
		const byPlugin = await n.thingIn(n.pi, "Plugin's", { text: "seeded" });
		assert.deepEqual((await stored(byPlugin)).at(0)?.author, { kind: "server" });
		assert.deepEqual(await stored(await n.thingIn(n.pi, "Empty")), []);
		await refused(n.thingIn(n.pi, "Bad", { text: "" }), "invalid");
		await refused(n.thingIn(n.pi, "Bad", { text: 3 }), "invalid");
	});

	it("drops a notebook's notes when it goes with its last link, and only its; its `deleted` may run again", async () => {
		const ann = await n.person("Ann");
		const [notebook, other] = [await n.thingIn(n.pi), await n.thingIn(n.pi)];
		await n.holding(ann, n.pi, notebook, (notes, ctx) => notes.add!({ text: "gone" }, ctx));
		await n.holding(ann, n.pi, other, (notes, ctx) => notes.add!({ text: "kept" }, ctx));
		await n.holding(ann, n.pi, notebook, (notes, ctx) => notes.setOrder!({ order: "oldest" }, ctx));
		await n.things.remove({ workspace: n.pi, thing: notebook }, context);
		await eventually(
			() => stored(notebook),
			(rows) => rows.length === 0,
		);
		const store = await n.host.get(NotesStore, {}, context);
		await eventually(
			async () => (await store.orders.ofNotebook.page({ notebook }, 1, context)).items,
			(rows) => rows.length === 0,
		);
		// The things layer runs `deleted` again after a failure or a restart: a second run finds nothing and succeeds.
		const { deleted } = await kindHooks(n.host, NotesKind.name, context);
		await n.host.root((ctx) => deleted!(notebook, ctx), context);
		assert.deepEqual(
			(await stored(other)).map(({ text }) => text),
			["kept"],
		);
	});
});

describe("who gets what in a notebook", () => {
	it("gives a person put in and the session's agent Read and Write; nobody outside is let in", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const notebook = await n.thingIn(s1);
		const both = [...READ, ...WRITE].sort();
		assert.deepEqual(await n.granted(ann, s1, notebook), both);
		assert.deepEqual(await n.granted(AGENT, s1, notebook), both);
		await refused(n.granted({ kind: "worker", session: ids.session("s2") }, s1, notebook));
		const dana = await n.things.createPerson({ name: "Dana", madeBy: BY }, context);
		await refused(n.granted({ kind: "person", person: dana, name: "Dana" }, s1, notebook));
	});

	it("leaves Leo, a Viewer of the notebook, only a reader: the list and pages, no writing member", async () => {
		const [ann, leo] = [await n.person("Ann"), await n.person("Leo")];
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 2);
		await n.role(n.pi, notebook, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, notebook, async (notes, ctx) => {
			assert.deepEqual([...notes.granted].sort(), READ);
			assert.deepEqual(
				[notes.add, notes.edit, notes.remove, notes.setOrder],
				[undefined, undefined, undefined, undefined],
			);
			assert.deepEqual(texts(notes), ["n1", "n0"]);
			assert.equal((await notes.page!({}, ctx)).rows.length, 2);
		});
	});

	it("gives a Participant of the notebook Write and Read with it", async () => {
		const [ann, leo] = [await n.person("Ann"), await n.person("Leo")];
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 2);
		await n.role(n.pi, notebook, { kind: "person", person: leo.person }, "participant");
		await n.holding(leo, n.pi, notebook, async (notes, ctx) => {
			assert.deepEqual([...notes.granted].sort(), [...READ, ...WRITE].sort());
			assert.deepEqual(texts(notes), ["n1", "n0"]);
			assert.equal((await notes.page!({}, ctx)).rows.length, 2);
			await notes.add!({ text: "seen" }, ctx);
			await until(notes.list!, (list) => list.rows[0]?.text === "seen", within("his own note", ctx));
		});
	});

	it("denies Leo once his None row on the notebook lands: live on the same hold, and at the next", async () => {
		const leo = await n.person("Leo");
		const notebook = await n.thingIn(n.pi);
		await n.holding(leo, n.pi, notebook, async (notes, ctx) => {
			assert.notEqual(notes.list, undefined);
			await n.role(n.pi, notebook, { kind: "person", person: leo.person }, "none");
			await until(
				notes.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
		await refused(n.granted(leo, n.pi, notebook));
	});

	it("gives the owner Read and Write by their Admin row at Pi, also with a None row of theirs on the notebook", async () => {
		const owner = await machineOwner(n, context);
		const notebook = await n.thingIn(n.pi);
		await n.role(n.pi, notebook, { kind: "person", person: owner.person }, "none");
		assert.deepEqual(
			await n.granted({ kind: "person", person: owner.person, name: owner.name }, n.pi, notebook),
			[...READ, ...WRITE].sort(),
		);
	});

	it("follows the roles live, on the same hold: a Viewer row leaves a reader, kept by it alone, then denied", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			await notes.add!({ text: "first" }, ctx);
			await n.role(n.pi, notebook, { kind: "person", person: ann.person }, "viewer");
			await until(notes.state, (state) => state.kind === "live" && notes.add === undefined, within("a reader", ctx));
			assert.deepEqual([...notes.granted].sort(), READ);
			assert.deepEqual(texts(notes), ["first"]);
			// Her row in Pi gone, her Viewer row on the notebook alone lets her in (an invite to one thing).
			await n.things.unsetRole({ workspace: n.pi, party: { kind: "person", person: ann.person } }, context);
			assert.equal(notes.state.value.kind, "live");
			await n.role(n.pi, notebook, { kind: "person", person: ann.person }, undefined);
			await until(
				notes.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Ann denied", ctx),
			);
		});
	});

	it("denies a notebook hidden in a workspace there, live, and still lets it in where it is shown", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		await n.things.setRole(
			{ workspace: n.pi, party: { kind: "person", person: ann.person }, role: "editor", source: BY, by: BY },
			context,
		);
		const notebook = await n.thingIn(n.pi, "Plan");
		await n.holding(ann, s1, notebook, async (notes, ctx) => {
			assert.equal(notes.name.value, "Plan");
			await n.things.setSwitch({ workspace: s1, item: { kind: "thing", thing: notebook }, shown: false }, context);
			await until(
				notes.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("hidden in s1", ctx),
			);
		});
		assert.equal(await n.holding(ann, n.pi, notebook, async (notes) => notes.name.value), "Plan");
	});
});

describe("a notebook's notes", () => {
	it("are the notebook's: the same for every reader; who may write each reader's rung", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const kim = await n.person("Kim", s1);
		const shared = await n.thingIn(s1, "Plan");
		await n.role(s1, shared, { kind: "person", person: kim.person }, "viewer");
		const note = await n.holding(ann, s1, shared, (notes, ctx) => notes.add!({ text: "linked twice" }, ctx));
		await n.holding(kim, s1, shared, async (notes) => {
			assert.equal(notes.add, undefined);
			assert.deepEqual(
				notes.list!.value.rows.map((row) => [row.note, row.text]),
				[[note, "linked twice"]],
			);
		});
	});

	it("show who wrote them last as the admission says, persons by their names, the last written first", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const [ann, ben] = [await n.person("Ann", s1), await n.person("Ben", s1)];
		const notebook = await n.thingIn(s1);
		await n.holding(ben, s1, notebook, async (watching, outer) => {
			const first = await n.holding(ann, s1, notebook, (notes, ctx) => notes.add!({ text: "Ann's" }, ctx));
			await n.holding(AGENT, s1, notebook, (notes, ctx) => notes.add!({ text: "the agent's" }, ctx));
			await until(watching.list!, (list) => list.rows.length === 2, within("two notes", outer));
			assert.deepEqual(
				watching.list!.value.rows.map(({ text, author }) => [text, author]),
				[
					["the agent's", { kind: "agent", session: "s1" }],
					["Ann's", { kind: "person", person: ann.person, name: "Ann" }],
				],
			);
			// Ben edits Ann's note: it is his now, and the last written.
			await watching.edit!({ note: first, text: "Ben's edit" }, outer);
			await until(watching.list!, (list) => list.rows[0]?.text === "Ben's edit", within("the edit first", outer));
			const [edited] = watching.list!.value.rows;
			assert.deepEqual([edited?.note, edited?.author], [first, { kind: "person", person: ben.person, name: "Ben" }]);
			await watching.remove!({ note: first }, outer);
			await until(watching.list!, (list) => list.rows.length === 1, within("one removed", outer));
		});
	});

	it("name up to 1,000 distinct authors of the loaded notes; past that a person shows by id (target §24)", async () => {
		const notebook = await n.thingIn(n.pi, "Team journal");
		const viewer = await n.person("Viewer");
		const store = await n.host.get(NotesStore, {}, context);
		const authors: PersonId[] = [];
		for (let i = 0; i < 1001; i++) {
			const person = await n.things.createPerson({ name: `Author ${i}`, madeBy: BY }, context);
			authors.push(person);
			await store.add({ notebook, text: `entry ${i}`, author: { kind: "person", person } }, context);
		}
		await n.holding(viewer, n.pi, notebook, async (notes, ctx) => {
			while (notes.list!.value.moreAfter) await notes.more!(ctx);
			const rows = notes.list!.value.rows;
			assert.equal(rows.length, 1001);
			// The names read are those of the first 1,000 authors by id; the last one by id shows its id.
			const last = authors.toSorted().at(-1)!;
			const byId = rows.filter(({ author }) => author.kind === "person" && author.name === author.person);
			assert.deepEqual(
				byId.map(({ author }) => author.kind === "person" && author.person),
				[last],
			);
		});
	});

	it("a note added builds that note only: every other loaded note keeps its object, named once (cost audit)", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			while (notes.list!.value.moreAfter) await notes.more!(ctx);
			const before = new Map(notes.list!.value.rows.map((row) => [row.note, row]));
			assert.equal(before.size, 120);
			await notes.add!({ text: "new" }, ctx);
			await until(notes.list!, (list) => list.rows[0]?.text === "new", within("the new note", ctx));
			const rebuilt = notes.list!.value.rows.filter((row) => before.get(row.note) !== row);
			assert.deepEqual(
				rebuilt.map(({ text }) => text),
				["new"],
			);
		});
	});

	it("refuses a note of another notebook, one that is gone, and texts outside the schema", async () => {
		const ann = await n.person("Ann");
		const [notebook, other] = [await n.thingIn(n.pi), await n.thingIn(n.pi)];
		const elsewhere = await n.holding(ann, n.pi, other, (notes, ctx) => notes.add!({ text: "other" }, ctx));
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			await refused(notes.edit!({ note: elsewhere, text: "taken" }, ctx), "invalid", "noNote");
			await refused(notes.remove!({ note: elsewhere }, ctx), "invalid", "noNote");
			const note = await notes.add!({ text: "mine" }, ctx);
			await notes.remove!({ note }, ctx);
			await refused(notes.remove!({ note }, ctx), "invalid", "noNote");
			await refused(notes.add!({ text: "" }, ctx), "invalid");
			await refused(notes.add!({ text: "x".repeat(10_001) }, ctx), "invalid");
		});
		assert.deepEqual(await n.holding(ann, n.pi, other, async (notes) => texts(notes)), ["other"]);
	});
});

describe("a notebook's pages", () => {
	it("are each caller's: a fresh holder sees the newest 50, `more` loads 50 more, for that caller only", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		await n.holding(ben, n.pi, notebook, async (bens) => {
			await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
				assert.deepEqual([texts(notes), notes.list!.value.moreAfter], [newestFirst(120).slice(0, 50), true]);
				await notes.more!(ctx);
				assert.deepEqual([notes.list!.value.rows.length, bens.list!.value.rows.length], [100, 50]);
				await notes.more!(ctx);
				assert.deepEqual([texts(notes), notes.list!.value.moreAfter], [newestFirst(120), false]);
				assert.deepEqual(texts(bens), newestFirst(120).slice(0, 50));
			});
		});
	});

	it("reach older notes after every shown one was removed", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			for (const { note } of notes.list!.value.rows) await notes.remove!({ note }, ctx);
			await until(notes.list!, (list) => list.rows.length === 0, within("all shown removed", ctx));
			assert.equal(notes.list!.value.moreAfter, true);
			await notes.more!(ctx);
			assert.deepEqual(texts(notes), newestFirst(70).slice(0, 50));
			await notes.more!(ctx);
			assert.deepEqual([texts(notes), notes.list!.value.moreAfter], [newestFirst(70), false]);
		});
	});

	it("show new and edited notes on top, keeping every loaded note: no gap, no duplicate", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			await notes.more!(ctx);
			const before = notes.list!.value.rows;
			for (const text of ["a", "b", "c"]) await notes.add!({ text }, ctx);
			await notes.edit!({ note: before.at(-1)!.note, text: "moved" }, ctx);
			await until(notes.list!, (list) => list.rows[0]?.text === "moved", within("the edit on top", ctx));
			const rows = notes.list!.value.rows;
			assert.deepEqual(
				rows.slice(0, 4).map(({ text }) => text),
				["moved", "c", "b", "a"],
			);
			assert.equal(new Set(rows.map(({ note }) => note)).size, rows.length);
			assert.deepEqual(
				rows.slice(4).map(({ note }) => note),
				before.slice(0, -1).map(({ note }) => note),
			);
		});
	});

	it("keep each caller's pages across a reload of the plugin", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 150);
		const holders = await n.holders([ann, ben], n.pi, notebook);
		try {
			const [anns, bens] = holders.held;
			await anns!.ref.more!(anns!.ctx);
			await n.reload();
			await anns!.ref.add!({ text: "after the reload" }, anns!.ctx);
			for (const { ref, ctx } of holders.held) {
				await until(ref.list!, (list) => list.rows[0]?.text === "after the reload", within("the new note", ctx));
			}
			assert.deepEqual([anns!.ref.list!.value.rows.length, bens!.ref.list!.value.rows.length], [101, 51]);
		} finally {
			await holders.release();
		}
	});

	it("can be read a page at a time without changing what the caller holds", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			const first = await notes.page!({}, ctx);
			assert.equal(first.rows.length, 50);
			const second = await notes.page!({ after: first.next! }, ctx);
			const third = await notes.page!({ after: second.next! }, ctx);
			assert.deepEqual(
				[...first.rows, ...second.rows, ...third.rows].map(({ text }) => text),
				newestFirst(120),
			);
			assert.equal(third.next, undefined);
			assert.deepEqual(first.rows[0]?.author, { kind: "person", person: ann.person, name: "Ann" });
			assert.equal(notes.list!.value.rows.length, 50);
		});
	});
});

describe("a notebook's order", () => {
	it("is newest first by default; `setOrder` restarts every open list in the new order, and back", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 120);
		const holders = await n.holders([ann, ben], n.pi, notebook);
		try {
			const [anns, bens] = holders.held;
			for (const { ref } of holders.held) {
				assert.deepEqual([ref.order!.value, texts(ref)], ["newest", newestFirst(120).slice(0, 50)]);
			}
			await bens!.ref.more!(bens!.ctx);
			await bens!.ref.setOrder!({ order: "oldest" }, bens!.ctx);
			for (const { ref, ctx } of holders.held) {
				await until(ref.list!, (list) => list.rows[0]?.text === "n0", within("oldest first", ctx));
				assert.deepEqual([ref.order!.value, texts(ref)], ["oldest", newestFirst(120).reverse().slice(0, 50)]);
			}
			const notes = anns!.ref;
			const ctx = anns!.ctx;
			// The agent's page read follows it, and says its order.
			const page = await notes.page!({}, ctx);
			assert.deepEqual([page.order, page.rows.slice(0, 2).map(({ text }) => text)], ["oldest", ["n0", "n1"]]);
			await notes.add!({ text: "latest" }, ctx);
			await notes.setOrder!({ order: "newest" }, ctx);
			await until(notes.list!, (list) => list.rows[0]?.text === "latest", within("newest first again", ctx));
			assert.equal(notes.order!.value, "newest");
		} finally {
			await holders.release();
		}
	});

	it("refuses a page cursor of the order before (`orderChanged`), and a value that is no order", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await fill(ann, notebook, 60);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			const first = await notes.page!({}, ctx);
			await notes.setOrder!({ order: "oldest" }, ctx);
			await refused(notes.page!({ after: first.next! }, ctx), "invalid", "orderChanged");
			await refused(notes.page!({ after: "sideways:abc" }, ctx), "invalid", "orderChanged");
			// A JavaScript caller past the types: the schema refuses it.
			await refused(notes.setOrder!({ order: "sideways" as "oldest" }, ctx), "invalid");
			assert.equal(notes.order!.value, "oldest");
		});
	});

	it("goes with the notebook: one made after it starts newest first again", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, notebook, (notes, ctx) => notes.setOrder!({ order: "oldest" }, ctx));
		await n.things.remove({ workspace: n.pi, thing: notebook }, context);
		const store = await n.host.get(NotesStore, {}, context);
		await eventually(
			async () => (await store.orders.ofNotebook.page({ notebook }, 1, context)).items,
			(rows) => rows.length === 0,
		);
		const other = await n.thingIn(n.pi);
		assert.equal(await n.holding(ann, n.pi, other, async (notes) => notes.order!.value), "newest");
	});
});

describe("the cost of a notebook's read", () => {
	// Identical live reads share one source in Chord (ERNDL-1176): the authors' names, the same for callers at the same
	// pages, are one read. A list follows a note by key: no run, one keyed lookup per holder (a probe).
	it("is one keyed lookup per holder per note, no run; a note by a new author adds one shared read of names", async () => {
		const persons = [await n.person("Ann"), await n.person("Ben"), await n.person("Cy")];
		const notebook = await n.thingIn(n.pi);
		const holders = await n.holders(persons, n.pi, notebook);
		try {
			const [ann, ben] = holders.held;
			const added = async (by: NonNullable<typeof ann>, text: string) => {
				const before = [n.count("chord.query.runs"), n.count("chord.query.probes")];
				await by.ref.add!({ text }, by.ctx);
				await Promise.all(
					holders.held.map(({ ref, ctx }) =>
						until(ref.list!, (list) => list.rows[0]?.text === text, within(text, ctx)),
					),
				);
				return [n.count("chord.query.runs") - before[0]!, n.count("chord.query.probes") - before[1]!];
			};
			await added(ann!, "first");
			assert.deepEqual(await added(ann!, "second"), [0, 3], "each holder's list by key, no names");
			assert.deepEqual(
				await added(ben!, "Ben's"),
				[1, 3],
				"each holder's list by key, and the names of its new author once",
			);
		} finally {
			await holders.release();
		}
	});
});

describe("a released notebook", () => {
	it("is collected", async () => {
		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		const refs: WeakRef<object>[] = [];
		await n.holding(ann, n.pi, notebook, async (notes) => {
			refs.push(new WeakRef(notes), new WeakRef(notes.list!));
		});
		assert.ok(await collected(refs));
	});
});

/**
 * What the paused store's next `add` does (`undefined`: nothing special): it waits for `gate` before it writes, or, as
 * a write in two steps, writes its note, then waits, then writes `late` too; `entered` resolves once it waits, `done`
 * with how its last write ended (`written`, or the refusal's code).
 */
let pause:
	| {
			readonly gate: Promise<void>;
			readonly steps: 1 | 2;
			readonly entered: PromiseWithResolvers<void>;
			readonly done: PromiseWithResolvers<string>;
	  }
	| undefined;

/**
 * Serves `NotesStore` on `host` with its next `add` paused as `pause` says (a slow write; the store's line is free).
 * The store is the plugin's own object, served inside its facet: no test kit hook reaches into it, so its `serve` is
 * wrapped for this one member.
 */
function pausingAdd(host: FacetHost<P4Principal>): FacetHost<P4Principal> {
	// The store's factory as `serveStore` passes it: its members' types are Chord's, generic here.
	type Factory = (params: unknown, self: unknown) => Record<string, unknown>;
	type Add = (args: { readonly text: string }, ctx: Context) => Promise<unknown>;
	const serve = (type: unknown, factory: Factory, ...rest: unknown[]) => {
		const own = (host.serve as (...args: unknown[]) => void).bind(host);
		if (type !== NotesStore) return own(type, factory, ...rest);
		return own(
			type,
			(params: unknown, self: unknown) => {
				const members = factory(params, self);
				const add = members.add as Add;
				return {
					...members,
					add: async (args: { readonly text: string }, ctx: Context) => {
						const now = pause;
						if (now === undefined) return add(args, ctx);
						pause = undefined;
						if (now.steps === 2) await add(args, ctx);
						now.entered.resolve();
						await now.gate;
						try {
							const note = await add(now.steps === 2 ? { ...args, text: "late" } : args, ctx);
							now.done.resolve("written");
							return note;
						} catch (error) {
							now.done.resolve(`refused ${(error as { readonly code?: string }).code}`);
							throw error;
						}
					},
				};
			},
			...rest,
		);
	};
	return new Proxy(host, {
		get: (target, key, receiver) => (key === "serve" ? serve : Reflect.get(target, key, receiver)),
	});
}

/** The notes plugin with its store's next `add` paused (`pause`). */
const pausedNotes = defineFacet((host, self) => notesServer.setup(pausingAdd(host), self));

describe("a write landing after its notebook went (target §22)", () => {
	/**
	 * A notes server whose store's next `add` is paused (`steps`), a notebook in Pi, and that `add` started by the
	 * server; `settled` waits until the notebook's retirement ran to its end.
	 */
	async function racing(steps: 1 | 2) {
		const m = await kindServerOn(
			{ name: NOTES, root: ROOT, server: pausedNotes },
			NotesKind,
			context,
			[],
			"recorded",
		);
		const notebook = await m.thingIn(m.pi);
		const gate = Promise.withResolvers<void>();
		const now = {
			gate: gate.promise,
			steps,
			entered: Promise.withResolvers<void>(),
			done: Promise.withResolvers<string>(),
		};
		pause = now;
		const ref = await m.host.get(NotesKind.contract, { workspace: m.pi, thing: notebook }, context);
		const answer = ref.add!({ text: "first" }, context).then(
			() => "answered",
			(error: { readonly code?: string }) => `refused ${error.code}`,
		);
		await now.entered.promise;
		const store = await m.host.get(NotesStore, {}, context);
		const notes = async () =>
			(await store.notes.ofNotebook.page({ notebook, order: "newest" }, 5, context)).items.map(({ text }) => text);
		const settled = () =>
			eventually(
				() => m.world.runs("pi.things.retire"),
				(runs) => runs === 0,
			);
		return {
			m,
			notebook,
			open: () => gate.resolve(),
			answer,
			done: now.done.promise,
			notes,
			settled,
			release: () => ref.release(),
		};
	}

	afterEach(() => {
		pause = undefined;
	});

	it("a call that wrote before the removal is spared and writes again after the clear: the run again removes it", async () => {
		const race = await racing(2);
		try {
			const reruns = race.m.count(CLEANUP_RERUNS);
			assert.deepEqual(await race.notes(), ["first"]);
			await race.m.things.remove({ workspace: race.m.pi, thing: race.notebook }, context);
			// The first run cleared the notebook while the call still runs.
			await eventually(race.notes, (texts) => texts.length === 0);
			race.open();
			// Its later write committed and the call answers: the removal spared it (Chord: "a call that committed
			// answers").
			assert.equal(await race.done, "written");
			assert.equal(await race.answer, "answered");
			await race.settled();
			assert.equal(race.m.count(CLEANUP_RERUNS) - reruns, 1);
			assert.deepEqual(await race.notes(), []);
		} finally {
			race.open();
			race.release();
			await race.m.close();
		}
	});

	it("a call parked before its first write when its notebook goes: refused, nothing written, one run", async () => {
		const race = await racing(1);
		try {
			const reruns = race.m.count(CLEANUP_RERUNS);
			await race.m.things.remove({ workspace: race.m.pi, thing: race.notebook }, context);
			// Not committed: the denial rejects it and aborts its context, so the store's write is cancelled.
			assert.equal(await race.answer, "refused forbidden");
			race.open();
			assert.match(await race.done, /^refused /);
			await race.settled();
			assert.equal(race.m.count(CLEANUP_RERUNS) - reruns, 0, "one run: no call ran beside it");
			assert.deepEqual(await race.notes(), []);
		} finally {
			race.open();
			race.release();
			await race.m.close();
		}
	});

	it("the notes plugin reloads while a spared call is parked: nothing is left once it ends", async () => {
		const race = await racing(2);
		try {
			await race.m.things.remove({ workspace: race.m.pi, thing: race.notebook }, context);
			await eventually(race.notes, (texts) => texts.length === 0);
			const reloaded = race.m.reload();
			race.open();
			await race.done;
			await race.answer;
			await reloaded;
			await race.settled();
			assert.deepEqual(await race.notes(), []);
		} finally {
			race.open();
			race.release();
			await race.m.close();
		}
	});
});
