// A shared text per thing on a server (`thing-text.ts`, `text-source.ts`, `text-session.ts`; target §4 "A text per
// thing"): people typing at once through real holds converge on the owner's text, their editors patched with the change
// sets they're handed; an agent's replacement racing a person's typing keeps both; a source's outside change merges
// with typing; an agent's edit shows as its cursor, named by its session, and fades; a reader sees cursors and edits
// nothing; a client's number belongs to its caller; the log is checkpointed into the snapshot and a joiner still
// converges; a fold makes the ids anew while people type; the text survives its owner and the plugin's reload; deleting a thing
// retires its text; a batch of typing costs tens of bytes on the wire whatever the text's length; the owner's state
// is collected once nobody holds it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ChangeSet, type Text } from "@codemirror/state";
import {
	arr,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	isChordError,
	method,
	obj,
	type P4Principal,
	participant,
	plugin,
	type Reference,
	sessionOf,
	type ThingId,
	until,
	viewer,
} from "@earendil-works/p4/v1";
import { documentSource, type SourceEdits, thingServer } from "@earendil-works/p4/v1/server";
import { type KindServer, kindServer, Place, within } from "@earendil-works/p4/v1/testing";
import { textOf } from "../../src/things/text-mutations.ts";
import { AGENT_CURSOR_MS, type ShownCursor, TextSession } from "../../src/things/text-session.ts";
import { TextReplacement } from "../../src/things/thing-text.ts";
import { collected, eventually } from "../until.ts";
import { BY, type Person } from "./kind-server.ts";

const pad = plugin("test.pad");

const label = (key: string) => ({ namespace: "test.pad", key, params: [] });

const PadText = pad.text("text");

/** A pad: Read follows its text and shows a cursor, Write edits it and replaces exact text in it (as an agent's tool). */
const Pad = pad.thing("pad", {
	version: 1,
	state: { ...PadText.state },
	methods: { ...PadText.methods, replace: method(obj({ edits: arr(TextReplacement) }), int({ min: 0 })) },
	events: { ...PadText.events },
	ticks: {
		read: { label: label("read"), gives: [...PadText.reads], atLeast: viewer },
		write: { label: label("write"), gives: ["read", "replace", ...PadText.writes], atLeast: participant },
	},
});

/** The outside changes of the pads whose source follows them, by thing: what a file's watcher would call. */
const OUTSIDE = new Map<ThingId, SourceEdits>();

/** Weak references to each source made, for the GC case. */
const SOURCES: WeakRef<object>[] = [];

const PadServer = pad.textServer(Pad, PadText, {
	version: 1,
	maxLength: 10_000_000,
	source: ({ thing, store }) => {
		const source = {
			...documentSource(store, { seed: async () => "seeded" }),
			follow: (edits: SourceEdits) => {
				OUTSIDE.set(thing, edits);
				return () => OUTSIDE.delete(thing);
			},
		};
		SOURCES.push(new WeakRef(source));
		return source;
	},
});

const server = defineFacet((host) => {
	thingServer(host, Pad, {
		texts: [PadServer],
		implement: ({ thing, caller, self }) => {
			const text = PadServer.at(self, thing, caller);
			return { ...text.members, replace: ({ edits }, ctx) => text.replace(edits, ctx) };
		},
	});
});

let k: KindServer<typeof Pad>;
let ann: Person;
let ben: Person;
beforeEach(async () => {
	k = await kindServer({ name: pad.name, root: "", server }, Pad, context);
	ann = await k.person("Ann");
	ben = await k.person("Ben");
});
/** Every editor a case opened: closed after it, whatever it did. */
const OPEN: Editor[] = [];
afterEach(async () => {
	for (const editor of OPEN.splice(0)) await editor.session.close();
	await k.close();
});

/** A pad in Pi, Ann and Ben Participants on it. */
async function padOfBoth(): Promise<ThingId> {
	const thing = await k.thingIn(k.pi);
	for (const person of [ann, ben]) await k.role(k.pi, thing, { kind: "person", person: person.person }, "participant");
	return thing;
}

/** Session `name`'s agents, Participants on `thing`: their principal (their session a place under Pi, named `name`). */
async function agentOn(thing: ThingId, name: string): Promise<P4Principal> {
	const workspace = await k.things.makeWorkspace(
		{ kind: Place.name, workspace: k.pi, name, input: {}, by: BY },
		context,
	);
	const session = sessionOf(workspace);
	await k.role(workspace, workspace, { kind: "agent", session }, "editor");
	await k.role(k.pi, thing, { kind: "agent", session }, "participant");
	return { kind: "worker", session };
}

/** An editor on a held pad: its session, and its document as the session's change sets left it. */
type Editor = { session: TextSession; doc: Text; cursors: ShownCursor[]; refused: unknown[] };

/** Opens an editor on `ref`: a session sending once per turn of the event loop. */
async function editorOn(ref: Reference<typeof Pad.contract>, ctx: Ctx<P4Principal>): Promise<Editor> {
	const editor = {} as Editor;
	editor.cursors = [];
	editor.refused = [];
	editor.session = await TextSession.open(
		{
			log: ref.text!,
			state: ref.state,
			cursors: ref.textCursors!,
			open: (args, c) => ref.textOpen!(args, c),
			select: (args, c) => ref.textSelect!(args, c),
			...(ref.textEdit === undefined ? {} : { edit: (args, c) => ref.textEdit!(args, c) }),
		},
		{
			changes: (changes) => {
				editor.doc = changes.apply(editor.doc);
			},
			cursors: () => {
				editor.cursors = editor.session.cursors();
			},
			refused: (error) => editor.refused.push(error),
		},
		(fn) => {
			const at = setImmediate(fn);
			return () => clearImmediate(at);
		},
		ctx,
	);
	editor.doc = editor.session.text;
	OPEN.push(editor);
	return editor;
}

/** Types `insert` over `from` to `to` in `editor`, as its editor would. */
function type(editor: Editor, from: number, to: number, insert: string): void {
	const changes = ChangeSet.of({ from, to, insert: textOf(insert) }, editor.doc.length);
	editor.doc = changes.apply(editor.doc);
	const correction = editor.session.edit(changes);
	if (correction !== undefined) editor.doc = correction.apply(editor.doc);
}

/** Waits until every editor has nothing pending and shows `text` (the owner's, read through the first one). */
async function settled(editors: readonly Editor[], ref: Reference<typeof Pad.contract>, ctx: Ctx<P4Principal>) {
	// The sessions' state is no watchable: polled.
	await eventually(() => editors.every((editor) => !editor.session.pending), Boolean);
	const owner = await PadServerRead(ref, ctx);
	for (const editor of editors) {
		await eventually(() => editor.session.text.toString() === owner, Boolean);
		assert.equal(editor.doc.toString(), editor.session.text.toString(), "the editor shows the session's text");
	}
	return owner;
}

/** The owner's text now, through a fresh snapshot. */
async function PadServerRead(ref: Reference<typeof Pad.contract>, ctx: Ctx<P4Principal>): Promise<string> {
	return (await ref.textOpen!({}, ctx)).snapshot.text;
}

describe("people typing at once", () => {
	it("converge on the owner's text, each editor patched to it", async () => {
		const thing = await padOfBoth();
		const holders = await k.holders([ann, ben], k.pi, thing);
		try {
			const [a, b] = holders.held;
			const anns = await editorOn(a!.ref, a!.ctx);
			const bens = await editorOn(b!.ref, b!.ctx);
			assert.equal(anns.doc.toString(), "seeded", "the first open seeds the text");
			let seed = 7;
			const next = () => {
				seed = (seed * 48271) % 2147483647;
				return seed / 2147483647;
			};
			for (let i = 0; i < 200; i++) {
				const editor = next() < 0.5 ? anns : bens;
				const at = Math.floor(next() * (editor.doc.length + 1));
				const to = next() < 0.3 ? Math.min(editor.doc.length, at + 2) : at;
				type(editor, at, to, next() < 0.8 ? ("ab😀"[Math.floor(next() * 3)] ?? "a") : "");
				if (i % 10 === 0) await new Promise((resolve) => setImmediate(resolve));
			}
			const text = await settled([anns, bens], a!.ref, a!.ctx);
			assert.ok(text.isWellFormed());
			await anns.session.close();
			await bens.session.close();
		} finally {
			await holders.release();
		}
	});

	it("keep both an agent's replacement and a person's typing that raced it", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 6, 6, " text here");
			await settled([editor], ref, ctx);
			type(editor, editor.doc.length, editor.doc.length, " and more");
			await k.holding(agent, k.pi, thing, (held, actx) =>
				held.replace!({ edits: [{ old: "text", new: "words" }] }, actx),
			);
			assert.equal(await settled([editor], ref, ctx), "seeded words here and more");
			await editor.session.close();
		});
	});

	it("shows an agent's edit as its cursor, named by its session, until it fades", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			await k.holding(agent, k.pi, thing, (held, actx) =>
				held.replace!({ edits: [{ old: "seeded", new: "seeded by an agent" }] }, actx),
			);
			await eventually(() => editor.cursors.length === 1, Boolean);
			// The replaced range selected, where the agent wrote: its insert's characters.
			assert.deepEqual(
				editor.cursors.map(({ name, anchor, head, agent }) => ({ name, anchor, head, agent })),
				[{ name: "Research", anchor: 0, head: "seeded by an agent".length, agent: true }],
			);
			const shown = Date.now();
			await eventually(() => editor.cursors.length === 0, Boolean);
			assert.ok(Date.now() - shown >= AGENT_CURSOR_MS - 100, "it shows for `AGENT_CURSOR_MS`");
			await editor.session.close();
		});
	});

	it("merges a source's outside change with typing", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "A ");
			await eventually(() => OUTSIDE.has(thing), Boolean);
			// On disk someone appended a line while Ann typed at the start.
			await OUTSIDE.get(thing)!.setText("seeded\nfrom disk", ctx);
			type(editor, 2, 2, "B ");
			assert.equal(await settled([editor], ref, ctx), "A B seeded\nfrom disk");
			await editor.session.close();
		});
	});
});

describe("who edits and who is shown", () => {
	it("shows a reader's cursor to a writer, and takes no edit from the reader", async () => {
		const thing = await padOfBoth();
		const leo = await k.person("Leo");
		await k.role(k.pi, thing, { kind: "person", person: leo.person }, "viewer");
		const holders = await k.holders([ann, leo], k.pi, thing);
		try {
			const [a, l] = holders.held;
			assert.equal(l!.ref.textEdit, undefined, "a reader has no edit");
			const writer = await editorOn(a!.ref, a!.ctx);
			const reader = await editorOn(l!.ref, l!.ctx);
			reader.session.select(2, 4);
			await eventually(() => writer.cursors.length === 1, Boolean);
			assert.deepEqual(
				writer.cursors.map(({ name, anchor, head }) => ({ name, anchor, head })),
				[{ name: "Leo", anchor: 2, head: 4 }],
			);
			await reader.session.close();
			await eventually(() => writer.cursors.length === 0, Boolean);
			await writer.session.close();
		} finally {
			await holders.release();
		}
	});

	it("answers resync to a batch from a client number given to another caller", async () => {
		const thing = await padOfBoth();
		const holders = await k.holders([ann, ben], k.pi, thing);
		try {
			const [a, b] = holders.held;
			const { client, snapshot } = await a!.ref.textOpen!({}, a!.ctx);
			const answer = await b!.ref.textEdit!(
				{
					lineage: snapshot.lineage,
					client,
					seq: 1,
					mutations: [[2, null, 0, `${client.toString(36)}.0`, 0, "x"]],
				},
				b!.ctx,
			);
			assert.deepEqual(answer, { kind: "resync" });
		} finally {
			await holders.release();
		}
	});

	it("refuses a batch making ids in another client's bunches", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const { client, snapshot } = await ref.textOpen!({}, ctx);
			const refusal = await ref.textEdit!(
				{ lineage: snapshot.lineage, client, seq: 1, mutations: [[2, null, 0, "zz.0", 0, "x"]] },
				ctx,
			).catch((error: unknown) => error);
			assert.ok(isChordError(refusal) && refusal.code === "invalid");
		});
	});
});

describe("the log and the store", () => {
	it("checkpoints the log into the snapshot, and a client joining then converges", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			// Each batch a line of 1 KiB: past `CHECKPOINT_AT_LEAST` (64 KiB) the log is checkpointed.
			for (let i = 0; i < 80; i++) {
				type(editor, editor.doc.length, editor.doc.length, `${"x".repeat(1023)}\n`);
				await eventually(() => !editor.session.pending, Boolean);
			}
			const log = ref.text!.value;
			assert.ok(log.first > 0, "rows before the checkpoint left the log");
			assert.ok(log.rows.length < 80, "the log keeps only its newest rows");
			const joiner = await editorOn(ref, ctx);
			assert.equal(await settled([editor, joiner], ref, ctx), editor.doc.toString());
			await editor.session.close();
			await joiner.session.close();
		});
	});

	it("keeps the text across the plugin's reload, typing going on", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 6, 6, " one");
			await settled([editor], ref, ctx);
			await k.reload();
			await until(ref.state, (state) => state.kind === "live", within("held again", ctx));
			type(editor, editor.doc.length, editor.doc.length, " two");
			assert.equal(await settled([editor], ref, ctx), "seeded one two");
			await editor.session.close();
		});
		await k.holding(ben, k.pi, thing, async (ref, ctx) => {
			assert.equal(await PadServerRead(ref, ctx), "seeded one two", "read again from the store");
		});
	});

	it("retires the text when its thing is deleted", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "x");
			await settled([editor], ref, ctx);
			await editor.session.close();
		});
		const store = await k.host.get(PadServer["~owner"].store.Store, {}, context);
		assert.notEqual((await store.logs.get(thing, context))?.lineage, undefined);
		await k.things.remove({ workspace: k.pi, thing }, context);
		await eventually(async () => (await store.logs.get(thing, context)) === undefined, Boolean);
		store.release();
	});
});

describe("a fold", () => {
	it("makes the ids anew while two people type: both go on, converge, keep their cursors, and the store keeps the new lineage", async () => {
		const thing = await padOfBoth();
		const holders = await k.holders([ann, ben], k.pi, thing);
		try {
			const [a, b] = holders.held;
			const anns = await editorOn(a!.ref, a!.ctx);
			const bens = await editorOn(b!.ref, b!.ctx);
			const lineage = a!.ref.text!.value.lineage;
			// Ben selects the last "d" of "seeded" and leaves it there.
			bens.session.select(5, 6);
			await eventually(() => anns.cursors.length === 1, Boolean);
			// Ann types a character at a time, each in another place: every one a run of its own, until the id list
			// outweighs the text (a fold is due past a quarter of it plus 16 KiB); Ben types at the end meanwhile.
			for (let i = 0; i < 3_000 && a!.ref.text!.value.lineage === lineage; i++) {
				// A stride far wider than a word: no two of her characters next to each other, so none joins a run.
				const at = (i * 7919) % (anns.doc.length + 1);
				type(anns, at, at, "a");
				if (i % 50 === 0) type(bens, bens.doc.length, bens.doc.length, "b");
				if (i % 20 === 0) await eventually(() => !anns.session.pending, Boolean);
			}
			await eventually(() => a!.ref.text!.value.lineage !== lineage, Boolean);
			// Ben's selection survives the fold: taken by position as the new ids, shown again on Ann's page where it was.
			await settled([anns, bens], a!.ref, a!.ctx);
			const d = anns.doc.toString().lastIndexOf("d");
			await eventually(
				() =>
					anns.cursors.some(
						({ anchor, head }) => head === d + 1 && anchor === anns.doc.toString().lastIndexOf("e", d) + 1,
					),
				Boolean,
			);
			type(bens, 0, 0, "after the fold ");
			type(anns, anns.doc.length, anns.doc.length, " and Ann's");
			const text = await settled([anns, bens], a!.ref, a!.ctx);
			assert.ok(text.startsWith("after the fold ") && text.endsWith(" and Ann's"), "both went on typing");
			const snapshot = (await a!.ref.textOpen!({}, a!.ctx)).snapshot;
			assert.notEqual(snapshot.lineage, lineage, "a new lineage");
			assert.ok(JSON.stringify(snapshot.ids).length < 1_000, "its ids a few runs, no tombstones");
		} finally {
			await holders.release();
		}
		await k.reload();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const { snapshot } = await ref.textOpen!({}, ctx);
			assert.ok(snapshot.text.startsWith("after the fold "), "the store opens on the folded text");
		});
	});
});

describe("cost", () => {
	it("sends a typing burst as tens of bytes per batch, whatever the text's length", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 6, "line of text\n".repeat(80_000));
			await settled([editor], ref, ctx);
			const watch = await ref.text!.watch(ctx);
			const frames: string[] = [];
			watch.start(async (call) => {
				if (call.kind === "value") frames.push(JSON.stringify(call.ops));
			});
			for (const [i, letter] of [..."hello"].entries()) type(editor, 500_000 + i, 500_000 + i, letter);
			await settled([editor], ref, ctx);
			await eventually(() => frames.some((frame) => frame.includes("hello")), Boolean);
			await watch.stop();
			const burst = frames.filter((frame) => frame.includes("hello"));
			assert.equal(burst.length, 1, "the burst is one row: one frame");
			// The row's op as the text codec writes it: the binary codec's is smaller still.
			assert.ok(burst[0]!.length < 100, `the burst's frame is ${burst[0]!.length} bytes: ${burst[0]}`);
			await editor.session.close();
		});
	});
});

describe("memory", () => {
	it("collects a text's owner and its kept state once nobody holds it", async () => {
		const thing = await padOfBoth();
		const before = SOURCES.length;
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "x");
			await settled([editor], ref, ctx);
			await editor.session.close();
		});
		const made = SOURCES.slice(before);
		assert.ok(made.length > 0);
		await eventually(() => !OUTSIDE.has(thing), Boolean);
		assert.ok(await collected(made), "the source and the state it kept are gone");
	});

	it("keeps nothing of a closed session: its client, its text and its follows go", async () => {
		const thing = await padOfBoth();
		const sessions: WeakRef<object>[] = [];
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "x");
			await settled([editor], ref, ctx);
			sessions.push(new WeakRef(editor.session), new WeakRef(editor.session.text));
			await editor.session.close();
			OPEN.splice(OPEN.indexOf(editor), 1);
		});
		assert.ok(await collected(sessions), "the closed session is gone");
	});
});
