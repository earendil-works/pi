// A shared text per thing on a server (`thing-text.ts`, `text-source.ts`, `text-session.ts`; target §4 "A text per
// thing"): people typing at once through real holds converge on the owner's text, their editors patched with the change
// sets they're handed; an agent's replacement racing a person's typing keeps both; a source's outside change merges
// with typing; an agent's edit shows as its cursor, by its session (each page names it for its reader), and fades (one
// whose time passed before the next cursor was heard at once, never with a negative timer); a
// person's server edit and an outside change show none; a reader sees cursors and edits
// nothing; a client's number belongs to its caller; the log is checkpointed into the snapshot and a joiner still
// converges; a fold makes the ids anew while people type; the text survives its owner and the plugin's reload; deleting a thing
// retires its text and its keyed texts; a thing's texts by key each their own, one retired alone; a batch of typing costs tens of bytes on the wire whatever the text's length; the owner's state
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
	invalid,
	isChordError,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	participant,
	plugin,
	type Reference,
	sessionOf,
	str,
	type ThingId,
	until,
	viewer,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { documentSource, type SourceEdits, thingServer } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, Place, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TextAnchor, TextQuote } from "../../src/things/text-anchor.ts";
import { type Mutation, textOf } from "../../src/things/text-mutations.ts";
import { AGENT_CURSOR_MS, CURSOR_GONE_MS, type ShownCursor, TextSession } from "../../src/things/text-session.ts";
import { KEPT_AFTER_CHECKPOINT } from "../../src/things/text-source.ts";
import { TextReplacement } from "../../src/things/thing-text.ts";
import { collected, eventually } from "../until.ts";
import { BY, type Person } from "./kind-server.ts";

const pad = plugin("test.pad");

const label = (key: string) => ({ namespace: "test.pad", key, params: [] });

const PadText = pad.text("text");

/** A pad: Read follows its text and shows a cursor, Write edits it and replaces exact text in it (as an agent's tool). */
const Pad = pad.thing("pad", {
	version: 1,
	/** The text a new pad starts with (`PadServer.start` in `making`); the source's seed when left out. */
	input: obj({ text: opt(str()) }),
	state: { ...PadText.state },
	methods: {
		...PadText.methods,
		replace: method(obj({ edits: arr(TextReplacement) }), int({ min: 0 })),
		quote: method(obj({ anchors: arr(TextAnchor) }), arr(TextQuote)),
		/** The pad's text of `key` now (a text of its own under the pad); `setKeyed` writes it whole. */
		readKeyed: method(obj({ key: str() }), str()),
		setKeyed: method(obj({ key: str(), text: str() }), int({ min: 0 })),
		retireKeyed: method(obj({ key: str() })),
	},
	events: { ...PadText.events },
	ticks: {
		read: { label: label("read"), gives: ["quote", ...PadText.reads], atLeast: viewer },
		write: {
			label: label("write"),
			gives: ["read", "replace", "readKeyed", "setKeyed", "retireKeyed", ...PadText.writes],
			atLeast: participant,
		},
	},
});

/** A note's first version: a method of its own, no text. */
const NoteV1 = pad.thing("note", {
	version: 1,
	methods: { ping: method(undefined, str()) },
	ticks: {
		read: { label: label("read"), gives: ["ping"], atLeast: viewer },
		write: { label: label("write"), gives: ["read"], atLeast: participant },
	},
});

/** A note's text, added to the kind that exists in its next version. */
const NoteBody = pad.text("body");

/** A note, version 2: the text's members added with Chord's `addMembers`, through the things layer's `Kind.evolve`. */
const Note = NoteV1.evolve((e) =>
	e
		.addMembers(NoteBody)
		.changeTick("read", { gives: ["ping", ...NoteBody.reads] })
		.changeTick("write", { gives: ["read", ...NoteBody.writes] }),
);

const NoteServer = pad.textServer(Note, NoteBody);

/** The outside changes of the pads whose source follows them, by thing: what a file's watcher would call. */
const OUTSIDE = new Map<ThingId, SourceEdits>();

/** Weak references to each source made, for the GC case. */
const SOURCES: WeakRef<object>[] = [];

const PadServer = pad.textServer(Pad, PadText, {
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
	thingServer(host, Note, {
		texts: [NoteServer],
		implement: ({ thing, caller, self }) => ({
			...NoteServer.at(self, thing, caller).members,
			ping: async () => "pong",
		}),
		// Version 1's holders bind: version 2 only added members, so nothing of version 1 maps.
		accepts: { 1: {} },
	});
	thingServer(host, Pad, {
		texts: [PadServer],
		making: async ({ thing, input }, ctx) => {
			if (input.text !== undefined) await PadServer.start(thing, input.text, ctx);
		},
		implement: ({ thing, caller, self }) => {
			const text = PadServer.at(self, thing, caller);
			return {
				...text.members,
				replace: async ({ edits }, ctx) => (await text.replace(edits, ctx)).counter,
				quote: ({ anchors }, ctx) => text.quote(anchors, ctx),
				readKeyed: ({ key }, ctx) =>
					PadServer.writing(thing, key, caller, ctx, async (keyed) => (await keyed.read(ctx)).text),
				setKeyed: ({ key, text: whole }, ctx) =>
					PadServer.writing(thing, key, caller, ctx, async (keyed) => (await keyed.setText(whole, ctx)).counter),
				retireKeyed: async ({ key }, ctx) => {
					await PadServer.retire(thing, key, ctx);
					return null;
				},
			};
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
async function agentOn(thing: ThingId, name: string): Promise<PiRoamPrincipal> {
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
async function editorOn(ref: Reference<typeof Pad.contract>, ctx: Ctx<PiRoamPrincipal>): Promise<Editor> {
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
async function settled(editors: readonly Editor[], ref: Reference<typeof Pad.contract>, ctx: Ctx<PiRoamPrincipal>) {
	// The sessions' state is no watchable: polled.
	await eventually(() => editors.every((editor) => !editor.session.pending), Boolean);
	const owner = await textNow(ref, ctx);
	for (const editor of editors) {
		await eventually(() => editor.session.text.toString() === owner, Boolean);
		assert.equal(editor.doc.toString(), editor.session.text.toString(), "the editor shows the session's text");
	}
	return owner;
}

/** The owner's text now, through a fresh snapshot. */
async function textNow(ref: Reference<typeof Pad.contract>, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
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

	it("shows an agent's edit as its cursor, by its session, until it fades", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		assert.ok(agent.kind === "worker");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			await k.holding(agent, k.pi, thing, (held, actx) =>
				held.replace!({ edits: [{ old: "seeded", new: "seeded by an agent" }] }, actx),
			);
			await eventually(() => editor.cursors.length === 1, Boolean);
			// The replaced range selected, where the agent wrote: its insert's characters.
			assert.deepEqual(
				editor.cursors.map(({ client: _, ...cursor }) => cursor),
				[{ kind: "agent", session: agent.session, anchor: 0, head: "seeded by an agent".length }],
			);
			const shown = Date.now();
			await eventually(() => editor.cursors.length === 0, Boolean);
			assert.ok(Date.now() - shown >= AGENT_CURSOR_MS - 100, "it shows for `AGENT_CURSOR_MS`");
			await editor.session.close();
		});
	});

	for (const landed of [true, false])
		it(`merges a source's outside change with typing (${landed ? "after" : "before"} what was typed landed)`, async () => {
			const thing = await padOfBoth();
			await k.holding(ann, k.pi, thing, async (ref, ctx) => {
				const editor = await editorOn(ref, ctx);
				await eventually(() => OUTSIDE.has(thing), Boolean);
				type(editor, 0, 0, "A ");
				if (landed) assert.equal(await settled([editor], ref, ctx), "A seeded");
				// On disk someone appended a line while Ann typed at the start: against the file as it was (`base`), or the
				// change would take back what she typed meanwhile.
				await OUTSIDE.get(thing)!.setText("seeded\nfrom disk", ctx, { base: "seeded" });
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
				writer.cursors.map(({ client: _, ...cursor }) => cursor),
				[{ kind: "person", name: "Leo", anchor: 2, head: 4 }],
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
			assert.equal(await textNow(ref, ctx), "seeded one two", "read again from the store");
		});
	});

	it("retires the text when its thing is deleted, and every keyed text of it too", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "x");
			await settled([editor], ref, ctx);
			await editor.session.close();
			await ref.setKeyed!({ key: "a", text: "a box" }, ctx);
		});
		const store = await k.host.get(PadServer["~owner"].store.Store, {}, context);
		assert.notEqual((await store.logs.get(thing, context))?.lineage, undefined);
		assert.notEqual((await store.logs.get(`${thing}/a`, context))?.lineage, undefined);
		await k.things.remove({ workspace: k.pi, thing }, context);
		await eventually(async () => (await store.logs.get(thing, context)) === undefined, Boolean);
		await eventually(async () => (await store.logs.get(`${thing}/a`, context)) === undefined, Boolean);
		store.release();
	});
});

describe("many texts of one thing, by key", () => {
	it("keeps each key's text its own, the thing's own text (key \"\") untouched, and retires one key alone", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await ref.replace!({ edits: [{ old: "seeded", new: "the pad" }] }, ctx);
			await ref.setKeyed!({ key: "a", text: "first box" }, ctx);
			await ref.setKeyed!({ key: "b", text: "second box" }, ctx);
			assert.deepEqual(
				[await textNow(ref, ctx), await ref.readKeyed!({ key: "a" }, ctx), await ref.readKeyed!({ key: "b" }, ctx)],
				["the pad", "first box", "second box"],
			);
			const store = await k.host.get(PadServer["~owner"].store.Store, {}, context);
			await ref.retireKeyed!({ key: "a" }, ctx);
			await eventually(async () => (await store.logs.get(`${thing}/a`, context)) === undefined, Boolean);
			assert.notEqual(await store.logs.get(`${thing}/b`, context), undefined, "the other key stays");
			assert.equal(await textNow(ref, ctx), "the pad", "the thing's own text stays");
			store.release();
		});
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

describe("retries, folds and leaving (Astra's probes)", () => {
	it("keeps the followed log bounded across repeated folds", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const start = await ref.textOpen!({}, ctx);
			// One small text rewritten over and over: each call 256 mutations, many folds.
			let old = "seeded";
			const edits: { old: string; new: string }[] = [];
			for (let i = 0; i < 128; ++i) {
				const next = i % 2 === 0 ? "orange" : "seeded";
				edits.push({ old, new: next });
				old = next;
			}
			await k.holding(agent, k.pi, thing, async (held, actx) => {
				for (let i = 0; i < 20; ++i) await held.replace!({ edits }, actx);
			});
			const log = ref.text!.value;
			assert.notEqual(log.lineage, start.snapshot.lineage);
			assert.ok(log.first > 0, "the rows before a fold left the log");
			const bytes = JSON.stringify(log).length;
			assert.ok(bytes < KEPT_AFTER_CHECKPOINT * 2, `the log is ${bytes} bytes`);
		});
	});

	it("keeps a 100 KB pad's open bounded through 100,000 mutations at its tail", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		const holders = await k.holders([ann, ben], k.pi, thing);
		try {
			const a = holders.held[0]!;
			const seed = `${"x".repeat(99_999)}!`;
			await eventually(() => OUTSIDE.has(thing), Boolean);
			await OUTSIDE.get(thing)!.setText(seed, a.ctx);
			const opened = await Promise.all(holders.held.map(({ ref, ctx }) => ref.textOpen!({}, ctx)));
			const edits = Array.from({ length: 128 }, (_, i) =>
				i % 2 === 0 ? { old: "!", new: "?" } : { old: "?", new: "!" },
			);
			await k.holding(agent, k.pi, thing, async (worker, ctx) => {
				for (let i = 0; i < 391; i++) {
					if (i % 10 === 9) {
						await worker.replace!({ edits }, ctx);
						continue;
					}
					const actor = holders.held[i % 2]!;
					const client = opened[i % 2]!.client;
					const mutations: Mutation[] = [];
					for (let j = 0; j < 128; j++) {
						const bunch = `${client.toString(36)}.${(128 * i + j).toString(36)}`;
						mutations.push([2, "0.0", 99_998, bunch, 0, "+"], [4, bunch, 0, bunch, 0, 1]);
					}
					const lineage = actor.ref.text!.value.lineage;
					const result = await actor.ref.textEdit!({ client, seq: i + 1, lineage, mutations }, actor.ctx);
					assert.equal(result.kind, "applied");
				}
			});
			const after = await a.ref.textOpen!({}, a.ctx);
			assert.equal(after.snapshot.text.length, seed.length);
			const log = JSON.stringify(a.ref.text!.value).length;
			const snapshot = JSON.stringify(after.snapshot).length;
			console.log(
				`a 100 KB pad after 100,096 mutations: open ${snapshot + log} bytes (snapshot ${snapshot}, log ${log})`,
			);
			assert.ok(log < seed.length + KEPT_AFTER_CHECKPOINT + 4096, `the log is ${log} bytes`);
		} finally {
			await holders.release();
		}
	});

	it("sends a pending edit when the session is closed before its frame came", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const { context, cancel } = withCancel(ctx);
			const frames: (() => void)[] = [];
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					open: (args, c) => ref.textOpen!(args, c),
					edit: (args, c) => ref.textEdit!(args, c),
					select: (args, c) => ref.textSelect!(args, c),
				},
				undefined,
				(fn) => {
					frames.push(fn);
					return () => {};
				},
				context,
			);
			session.edit(ChangeSet.of({ from: 6, insert: "!" }, 6));
			await session.close().finally(() => cancel(new Error("unmounted")));
			assert.equal(await textNow(ref, ctx), "seeded!");
		});
	});

	it("refuses a server replacement with a lone surrogate, writing nothing", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(agent, k.pi, thing, async (ref, ctx) => {
			await refused(
				ref.replace!({ edits: [{ old: "seeded", new: "\ud83d" }] }, ctx),
				"invalid",
				"textSplitsCharacter",
			);
		});
		await k.holding(ann, k.pi, thing, async (ref, ctx) => assert.equal(await textNow(ref, ctx), "seeded"));
	});

	it("keeps a person's committed change when an outside edit comes with its base", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			type(editor, 0, 0, "A ");
			assert.equal(await settled([editor], ref, ctx), "A seeded");
			await eventually(() => OUTSIDE.has(thing), Boolean);
			// On disk "seeded" became "seeded\nfrom disk" meanwhile.
			await OUTSIDE.get(thing)!.setText("seeded\nfrom disk", ctx, { base: "seeded" });
			assert.equal(await settled([editor], ref, ctx), "A seeded\nfrom disk");
		});
	});

	it("drops a vanished person's caret on an idle text", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.now() });
			const editor = await editorOn(ref, ctx);
			const { client, snapshot } = await ref.textOpen!({}, ctx);
			await ref.textSelect!({ client, lineage: snapshot.lineage, selection: [null, 0, null, 0] }, ctx);
			await eventually(() => editor.cursors.length === 1, Boolean);
			t.mock.timers.tick(CURSOR_GONE_MS + 1);
			await new Promise((resolve) => setImmediate(resolve));
			assert.equal(editor.cursors.length, 0, "the editor was told at the expiry");
		});
	});

	it("fades a cursor whose time passed before the next was heard at once, never with a negative timer", async (t) => {
		const thing = await padOfBoth();
		const warnings: string[] = [];
		const warned = (warning: Error) => void warnings.push(warning.name);
		process.on("warning", warned);
		try {
			await k.holding(ann, k.pi, thing, async (ref, ctx) => {
				t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
				const editor = await editorOn(ref, ctx);
				// Nobody draws the cursors (a rendered view, no editor): nothing drops an expired one as cursors come.
				editor.session.listen(undefined);
				const selection: [null, number, null, number] = [null, 0, null, 0];
				const first = await ref.textOpen!({}, ctx);
				await ref.textSelect!({ client: first.client, lineage: first.snapshot.lineage, selection }, ctx);
				await eventually(() => editor.session.cursors().length === 1, Boolean);
				// The page stalls past the first cursor's time; the next cursor heard finds its fade already due.
				t.mock.timers.setTime(Date.now() + CURSOR_GONE_MS + 1);
				const second = await ref.textOpen!({}, ctx);
				await ref.textSelect!({ client: second.client, lineage: second.snapshot.lineage, selection }, ctx);
				await eventually(
					() => editor.session.cursors().map(({ client }) => client),
					(clients) => clients.length === 1 && clients[0] === second.client,
				);
				// The fade timer's turn, and a warning's (emitted on the next tick).
				await new Promise((resolve) => setTimeout(resolve, 0));
				await new Promise((resolve) => setImmediate(resolve));
			});
		} finally {
			process.off("warning", warned);
		}
		assert.deepEqual(
			warnings.filter((name) => name === "TimeoutNegativeWarning"),
			[],
			"no timer set for a time past",
		);
	});

	it("keeps no caller of a closed editor on a pad held open", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			for (let i = 0; i < 20; i++) {
				const editor = await editorOn(ref, ctx);
				await editor.session.close();
				OPEN.splice(OPEN.indexOf(editor), 1);
			}
			// Every one left: the owner keeps none of them (a reopen under an old number joins anew), across a reload too.
			const { client } = await ref.textOpen!({}, ctx);
			assert.equal(client, 21);
			await k.reload();
			await until(ref.state, (state) => state.kind === "live", within("held again", ctx));
			const again = await ref.textOpen!({ client: 3 }, ctx);
			assert.notEqual(again.client, 3, "a member that left is not one any more");
		});
	});

	it("reads one snapshot while a delayed reopen waits, however many rows come meanwhile", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const first = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			let reopens = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					open: async (args, c) => {
						if (args.client !== undefined) {
							reopens++;
							first.resolve();
							await release.promise;
						}
						return ref.textOpen!(args, c);
					},
					select: (args, c) => ref.textSelect!(args, c),
				},
				undefined,
				(fn) => {
					const at = setImmediate(fn);
					return () => clearImmediate(at);
				},
				ctx,
			);
			try {
				// An 80 KB replacement checkpoints the rows the session had not taken yet away: it reopens.
				await k.holding(agent, k.pi, thing, (held, actx) =>
					held.replace!({ edits: [{ old: "seeded", new: "x".repeat(80_000) }] }, actx),
				);
				await first.promise;
				for (let i = 0; i < 5; i++) await ref.textOpen!({}, ctx);
				await new Promise((resolve) => setImmediate(resolve));
				assert.equal(reopens, 1);
			} finally {
				release.resolve();
				await session.close();
			}
		});
	});

	it("sends a cursor again on the new lineage even when its new ids spell the same", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const a = await editorOn(ref, ctx);
			const b = await editorOn(ref, ctx);
			a.session.select(0, 1);
			await eventually(() => b.session.cursors().length === 1, Boolean);
			const old = ref.text!.value.lineage;
			const edits = Array.from({ length: 128 }, (_, i) =>
				i % 2 === 0 ? { old: "ded", new: "DED" } : { old: "DED", new: "ded" },
			);
			await k.holding(agent, k.pi, thing, (held, actx) => held.replace!({ edits }, actx));
			assert.notEqual(ref.text!.value.lineage, old);
			await eventually(() => b.session.cursors().filter((cursor) => cursor.kind === "person").length === 1, Boolean);
		});
	});
});

describe("anchors on the server", () => {
	it("quote the text now, say deleted once all of it went, and are refused on a lineage the text has left", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			const seed = editor.session.anchor(0, 4);
			const tail = editor.session.anchor(4, 6);
			type(editor, 2, 2, "_");
			await settled([editor], ref, ctx);
			assert.deepEqual(await ref.quote!({ anchors: [seed] }, ctx), [
				{ kind: "text", from: 0, to: 5, text: "se_ed" },
			]);
			type(editor, 5, 7, "");
			await settled([editor], ref, ctx);
			assert.deepEqual(await ref.quote!({ anchors: [tail] }, ctx), [{ kind: "deleted" }]);
			// A fold, the agent rewriting a word of its own: the anchor's lineage is gone; the session finds it again.
			type(editor, 5, 5, " x");
			await settled([editor], ref, ctx);
			const edits = Array.from({ length: 128 }, (_, i) =>
				i % 2 === 0 ? { old: " x", new: " y" } : { old: " y", new: " x" },
			);
			const before = ref.text!.value.lineage;
			await k.holding(agent, k.pi, thing, (held, actx) => held.replace!({ edits }, actx));
			assert.notEqual(ref.text!.value.lineage, before);
			await refused(ref.quote!({ anchors: [seed] }, ctx), "invalid", "textMoved");
			await eventually(() => editor.session.rangeOf(seed).kind === "range", Boolean);
			const range = editor.session.rangeOf(seed);
			assert.ok(range.kind === "range");
			assert.deepEqual(await ref.quote!({ anchors: [range.anchor] }, ctx), [
				{ kind: "text", from: 0, to: 5, text: "se_ed" },
			]);
		});
	});
});

describe("a new thing's first text", () => {
	it("is the make's from the first read on: never the seed, never empty", async () => {
		const thing = await k.thingIn(k.pi, "Pad", { text: "first words" });
		for (const person of [ann, ben])
			await k.role(k.pi, thing, { kind: "person", person: person.person }, "participant");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			assert.equal(await textNow(ref, ctx), "first words");
			const editor = await editorOn(ref, ctx);
			assert.equal(editor.doc.toString(), "first words");
			assert.equal(await PadServer.start(thing, "again", ctx), false, "a text stored stays");
			assert.equal(await textNow(ref, ctx), "first words");
		});
	});
});

describe("following a session", () => {
	it("tells its followers after every change: the person's, another's, a fold", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		const holders = await k.holders([ann, ben], k.pi, thing);
		try {
			const [a, b] = holders.held;
			const anns = await editorOn(a!.ref, a!.ctx);
			const bens = await editorOn(b!.ref, b!.ctx);
			const seen: string[] = [];
			const stop = anns.session.follow(() => seen.push(anns.session.text.toString()));
			type(anns, 6, 6, "!");
			assert.deepEqual(seen, ["seeded!"], "the person's own edit");
			type(bens, 0, 0, ">");
			await eventually(() => seen.at(-1) === ">seeded!", Boolean);
			const lineage = a!.ref.text!.value.lineage;
			const count = seen.length;
			const edits = Array.from({ length: 128 }, (_, i) =>
				i % 2 === 0 ? { old: "!", new: "?" } : { old: "?", new: "!" },
			);
			await k.holding(agent, k.pi, thing, (held, actx) => held.replace!({ edits }, actx));
			assert.notEqual(a!.ref.text!.value.lineage, lineage);
			// The agent's rows and the fold's: the text shown follows, and so does the follower.
			await eventually(async () => seen.length > count && seen.at(-1) === (await textNow(a!.ref, a!.ctx)), Boolean);
			stop();
			const before = seen.length;
			type(anns, 0, 0, "x");
			assert.equal(seen.length, before, "stopped");
		} finally {
			await holders.release();
		}
	});
});

describe("a text added to a kind that exists (`addMembers` through `Kind.evolve`)", () => {
	it("loads and serves the text's members on the new version; a holder of the version before still binds", async () => {
		const note = (await k.things.make(
			{ kind: Note.name, name: "Note", workspace: k.pi, input: {}, by: BY },
			context,
		)) as ThingId;
		await k.role(k.pi, note, { kind: "person", person: ann.person }, "participant");
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(Note.contract, { workspace: k.pi, thing: note });
				const { snapshot, client } = await ref.bodyOpen!({}, ctx);
				const answer = await ref.bodyEdit!(
					{
						lineage: snapshot.lineage,
						client,
						seq: 1,
						mutations: [[2, null, 0, `${client.toString(36)}.0`, 0, "a body"]],
					},
					ctx,
				);
				assert.equal(answer.kind, "applied");
				assert.equal((await ref.bodyOpen!({}, ctx)).snapshot.text, "a body");
				const before = await ctx.get(NoteV1.contract, { workspace: k.pi, thing: note });
				assert.equal(await before.ping!(ctx), "pong");
			},
			context,
			{ principal: ann },
		);
	});
});

describe("reopens, cursors, leaves and quotes", () => {
	it("a slow snapshot overtaken by a second checkpoint follows up on its own", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const first = Promise.withResolvers<void>(),
				gate = Promise.withResolvers<void>(),
				applied = Promise.withResolvers<void>();
			let reopens = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: async (args, c) => {
						const opened = await ref.textOpen!(args, c);
						if (args.client !== undefined && ++reopens === 1) {
							first.resolve();
							await gate.promise;
						}
						return opened;
					},
				},
				undefined,
				(fn) => {
					const at = setImmediate(fn);
					return () => clearImmediate(at);
				},
				ctx,
			);
			session.follow(() => applied.resolve());
			try {
				await ref.replace!({ edits: [{ old: "seeded", new: "x".repeat(80000) }] }, ctx);
				await first.promise;
				await ref.replace!({ edits: [{ old: "x".repeat(80000), new: "y".repeat(90000) }] }, ctx);
				assert.equal(reopens, 1);
				gate.resolve();
				await applied.promise;
				// The log taken after the first snapshot needs another: the session reads it on its own.
				await eventually(() => reopens === 2 && session.text.length === 90000, Boolean);
			} finally {
				gate.resolve();
				await session.close();
			}
		});
	});
	it("a session that survives owner reload can still leave", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const e = await editorOn(ref, ctx);
			const join = ref.text!.value.rows.at(-1)!;
			assert.equal(join[0], 1);
			const client = join[2];
			await k.reload();
			await until(ref.state, (s) => s.kind === "live", within("reloaded", ctx));
			type(e, 6, 6, "!");
			await e.session.flush();
			await e.session.close();
			const again = await ref.textOpen!({ client }, ctx);
			assert.notEqual(again.client, client, "a closed session must no longer be a member");
		});
	});
	it("a session surviving owner reload can still publish its cursor", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const opened = await ref.textOpen!({}, ctx);
			await k.reload();
			await until(ref.state, (s) => s.kind === "live", within("reloaded", ctx));
			const events: number[] = [];
			const sub = await ref.textCursors!.on(({ value }) => {
				events.push(value.client);
			}, ctx);
			const another = await ref.textOpen!({}, ctx);
			for (const who of [opened, another])
				await ref.textSelect!(
					{ client: who.client, lineage: who.snapshot.lineage, selection: [null, 0, null, 0] },
					ctx,
				);
			await eventually(() => events.includes(another.client), Boolean);
			sub.stop();
			assert.deepEqual(events, [opened.client, another.client]);
		});
	});
	it("a range sent to quote never returns half a surrogate pair", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const e = await editorOn(ref, ctx);
			type(e, 0, 0, "😀");
			await e.session.flush();
			const quotes = await ref.quote!({ anchors: [e.session.anchor(0, 1)] }, ctx).catch(() => []);
			for (const q of quotes) if (q.kind === "text") assert.ok(q.text.isWellFormed(), JSON.stringify(q.text));
		});
	});
});

describe("a present writer forgotten by the members' bound", () => {
	it("a present writer does not lose fresh typing to the 1024-member fold rule or get a successful flush for a refusal", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const e = await editorOn(ref, ctx);
			const previous = e.session.anchor(0, 1).lineage;
			// Repeated page opens without clean closes, then an agent folding a word.
			for (let i = 0; i < 1025; i++) await ref.textOpen!({}, ctx);
			const edits = Array.from({ length: 128 }, (_, i) =>
				i % 2 === 0 ? { old: "ded", new: "DED" } : { old: "DED", new: "ded" },
			);
			await ref.replace!({ edits }, ctx);
			await eventually(() => e.session.anchor(0, 1).lineage !== previous, Boolean);
			type(e, 6, 6, "!");
			const flush = await e.session.flush().then(
				() => "done",
				() => "refused",
			);
			const owner = await textNow(ref, ctx);
			assert.deepEqual(
				{ flush, owner, editor: e.doc.toString(), session: e.session.text.toString(), refused: e.refused.length },
				{ flush: "done", owner: "seeded!", editor: "seeded!", session: "seeded!", refused: 0 },
			);
		});
	});
});

describe("an agent's cursor and hidden names", () => {
	it("carries the agent's session, never a name read for the writer: each page names it as its reader may see it", async () => {
		const thing = await padOfBoth();
		const agent = await agentOn(thing, "Research");
		assert.ok(agent.kind === "worker");
		await k.role(agent.session, agent.session, { kind: "person", person: ann.person }, "none");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			await k.holding(agent, k.pi, thing, (held, c) => held.replace!({ edits: [{ old: "seeded", new: "new" }] }, c));
			await eventually(() => editor.cursors.some((cursor) => cursor.kind === "agent"), Boolean);
			const cursor = editor.cursors.find((shown) => shown.kind === "agent");
			assert.deepEqual(
				cursor === undefined ? undefined : { kind: cursor.kind, session: cursor.session, named: "name" in cursor },
				{ kind: "agent", session: agent.session, named: false },
				"no name the reader may not see travels with it",
			);
		});
	});

	it("shows no cursor for a person's server edit or an outside change", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const heard: unknown[] = [];
			const sub = await ref.textCursors!.on(({ value }) => void heard.push(value), ctx);
			await ref.replace!({ edits: [{ old: "seeded", new: "replaced" }] }, ctx);
			await eventually(() => OUTSIDE.has(thing), Boolean);
			await OUTSIDE.get(thing)!.setText("from disk", ctx);
			await new Promise((resolve) => setImmediate(resolve));
			sub.stop();
			assert.deepEqual(heard, []);
		});
	});
});

describe("a session's close and failures", () => {
	it("calls nobody after its close for a cursor heard while it drained", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const gate = Promise.withResolvers<void>();
			let calls = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: (args, c) => ref.textOpen!(args, c),
					edit: async (args, c) => {
						await gate.promise;
						return ref.textEdit!(args, c);
					},
				},
				{
					changes() {},
					refused() {},
					cursors() {
						calls++;
					},
				},
				() => () => {},
				ctx,
			);
			t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
			const other = await ref.textOpen!({}, ctx);
			session.edit(ChangeSet.of({ from: 0, insert: "!" }, 6));
			const closing = session.close();
			await ref.textSelect!(
				{ client: other.client, lineage: other.snapshot.lineage, selection: [null, 0, null, 0] },
				ctx,
			);
			gate.resolve();
			await closing;
			const atClose = calls;
			t.mock.timers.tick(CURSOR_GONE_MS + 1);
			assert.equal(calls, atClose, "timer still called after close");
		});
	});
	it("drains a whole paste at its close without animation frames, a batch right after each answer", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const reopened = Promise.withResolvers<void>();
			let sends = 0;
			// A hidden tab: animation frames are suspended. Only flush/close can push the edits through.
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: async (args, c) => {
						const result = await ref.textOpen!(args, c);
						if (args.client !== undefined) reopened.resolve();
						return result;
					},
					edit: (args, c) => {
						sends++;
						return ref.textEdit!(args, c);
					},
				},
				undefined,
				() => () => {},
				ctx,
			);
			t.mock.timers.enable({ apis: ["setTimeout"] });
			const paste = `${"x".repeat(256 * 1024)}!`;
			session.edit(ChangeSet.of({ from: 6, insert: paste }, 6));
			const closing = session.close();
			// The large batch checkpointed. Let the session process the snapshot; if the next batch has started,
			// let the owner finish it. Otherwise expire the drain: no animation frame will come.
			await reopened.promise;
			await new Promise((resolve) => setImmediate(resolve));
			if (sends < 2) t.mock.timers.tick(10001);
			await closing;
			assert.deepEqual({ sends, end: (await textNow(ref, ctx)).slice(-1) }, { sends: 2, end: "!" });
		});
	});
	it("ends a clean close whose last leave gets no answer, within its bound", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const leave = Promise.withResolvers<null>(),
				started = Promise.withResolvers<void>();
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: () => {
						started.resolve();
						return leave.promise;
					},
					open: (args, c) => ref.textOpen!(args, c),
				},
				undefined,
				() => () => {},
				ctx,
			);
			t.mock.timers.enable({ apis: ["setTimeout"] });
			let released = false;
			const closing = session.close().finally(() => {
				released = true;
			});
			try {
				await started.promise;
				t.mock.timers.tick(120001);
				await new Promise((resolve) => setImmediate(resolve));
				assert.equal(released, true, "still held after two minutes offline");
			} finally {
				leave.resolve(null);
				await closing;
			}
		});
	});
	it("reads the snapshot a log gap asked for while an edit was out, once that edit's call failed", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const answer = Promise.withResolvers<never>();
			let reopens = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: (args, c) => {
						if (args.client !== undefined) reopens++;
						return ref.textOpen!(args, c);
					},
					edit: () => answer.promise,
				},
				undefined,
				() => () => {},
				ctx,
			);
			session.edit(ChangeSet.of({ from: 6, insert: "!" }, 6));
			void session.flush().catch(() => {});
			await ref.replace!({ edits: [{ old: "seeded", new: "x".repeat(80000) }] }, ctx);
			assert.ok(ref.text!.value.first > 0);
			answer.reject(new Error("lost answer"));
			await new Promise((resolve) => setImmediate(resolve));
			const readsAfterFailure = reopens;
			t.mock.timers.enable({ apis: ["setTimeout"] });
			const closing = session.close();
			t.mock.timers.tick(10001);
			await closing;
			assert.equal(readsAfterFailure, 1, "the earlier log gap still needs a snapshot");
		});
	});

	it("reopens before sending anything more when a flush's batch is declined for a forgotten member", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const calls: string[] = [];
			let original = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: async (args, c) => {
						if (args.client !== undefined) calls.push("reopen");
						const opened = await ref.textOpen!(args, c);
						if (args.client === undefined) original = opened.client;
						return opened;
					},
					edit: async (args, c) => {
						const member = args.client === original ? "old" : "new";
						calls.push(member);
						const answer = await ref.textEdit!(args, c);
						// The redundant call under the already declined number loses its answer.
						if (member === "old" && calls.length > 1) throw new Error("lost reply");
						return answer;
					},
				},
				undefined,
				() => () => {},
				ctx,
			);
			try {
				for (let i = 0; i < 1025; i++) await ref.textOpen!({}, ctx);
				session.edit(ChangeSet.of({ from: 6, insert: "!" }, 6));
				const result = await session.flush().then(
					() => "done",
					() => "refused",
				);
				assert.deepEqual(
					{ calls, result, text: await textNow(ref, ctx) },
					{ calls: ["old", "reopen", "new"], result: "done", text: "seeded!" },
				);
			} finally {
				await session.close();
			}
		});
	});

	it("starts no reopen once ended, however late a failed edit's answer comes", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const answer = Promise.withResolvers<never>();
			let reopens = 0;
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: (args, c) => {
						if (args.client !== undefined) reopens++;
						return ref.textOpen!(args, c);
					},
					edit: () => answer.promise,
				},
				undefined,
				() => () => {},
				ctx,
			);
			session.edit(ChangeSet.of({ from: 6, insert: "!" }, 6));
			const flushed = session.flush().then(
				() => "done",
				() => "refused",
			);
			await ref.replace!({ edits: [{ old: "seeded", new: "x".repeat(80000) }] }, ctx);
			assert.ok(ref.text!.value.first > 0);
			t.mock.timers.enable({ apis: ["setTimeout"] });
			const closing = session.close();
			t.mock.timers.tick(10001);
			await closing;
			assert.equal(await flushed, "refused");
			assert.equal(reopens, 0);
			// The hook ends the port's context after close; the formerly blocked edit rejects then.
			answer.reject(new Error("unmounted"));
			await answer.promise.catch(() => {});
			assert.equal(reopens, 0, "no new calls after close");
		});
	});
});

describe("what the owner has, beside what is shown", () => {
	it("tells the followers when a snapshot acknowledges an own edit, also when nothing shown changes", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			const session = editor.session;
			const anchor = session.anchor(0, 4);
			const seen: string[] = [];
			session.follow(() => seen.push(session.committedRangeOf(anchor).kind));
			type(editor, 0, 4, "x".repeat(80000));
			await session.flush();
			assert.ok(ref.text!.value.first > 0);
			assert.equal(ref.text!.value.lineage, anchor.lineage);
			assert.equal(session.committedRangeOf(anchor).kind, "deleted");
			assert.deepEqual(seen, ["range", "deleted"]);
		});
	});

	it("tells the followers when an own row arrives, also when nothing shown changes", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const editor = await editorOn(ref, ctx);
			let told = 0;
			editor.session.follow(() => told++);
			type(editor, 6, 6, "!");
			const typed = editor.session.anchor(6, 7);
			assert.equal(told, 1, "told of the own edit");
			assert.equal(editor.session.committedRangeOf(typed).kind, "lost", "no owner's character yet");
			await eventually(() => told === 2, Boolean);
			assert.deepEqual(editor.session.committedRangeOf(typed), { kind: "range", from: 6, to: 7, anchor: typed });
			await editor.session.close();
		});
	});

	it("keeps a refused own delete's stretch the owner's: deleted only as shown while held, a range again after", async () => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const gate = Promise.withResolvers<void>();
			const refusals: unknown[] = [];
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: (args, c) => ref.textOpen!(args, c),
					edit: async () => {
						await gate.promise;
						throw invalid("args", "text: refused");
					},
				},
				{ changes() {}, cursors() {}, refused: (error) => refusals.push(error) },
				(fn) => {
					const at = setImmediate(fn);
					return () => clearImmediate(at);
				},
				ctx,
			);
			const seed = session.anchor(0, 4);
			const range = { kind: "range", from: 0, to: 4, anchor: seed };
			session.edit(ChangeSet.of({ from: 0, to: 6 }, 6));
			assert.deepEqual(session.rangeOf(seed), { kind: "deleted" });
			assert.deepEqual(session.committedRangeOf(seed), range);
			await new Promise((resolve) => setImmediate(resolve));
			assert.deepEqual(session.committedRangeOf(seed), range, "while the batch is out");
			gate.resolve();
			await eventually(() => refusals.length === 1, Boolean);
			assert.deepEqual([session.rangeOf(seed), session.committedRangeOf(seed)], [range, range]);
			assert.equal(session.text.toString(), "seeded");
			await session.close();
		});
	});
});

describe("a close that gives up its drain", () => {
	it("a close that gives up its drain also settles earlier flushes so actions can release their holds", async (t) => {
		const thing = await padOfBoth();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const session = await TextSession.open(
				{
					log: ref.text!,
					state: ref.state,
					cursors: ref.textCursors!,
					select: (args, c) => ref.textSelect!(args, c),
					open: (args, c) => ref.textOpen!(args, c),
					edit: async () => {
						throw new Error("offline");
					},
				},
				undefined,
				() => () => {},
				ctx,
			);
			t.mock.timers.enable({ apis: ["setTimeout"] });
			session.edit(ChangeSet.of({ from: 0, insert: "!" }, 6));
			let result = "blocked";
			void session.flush().then(
				() => {
					result = "done";
				},
				() => {
					result = "refused";
				},
			);
			const closed = session.close();
			t.mock.timers.tick(10001);
			await closed;
			assert.equal(result, "refused");
		});
	});
});
