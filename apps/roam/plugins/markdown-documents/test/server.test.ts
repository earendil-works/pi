// The Markdown documents plugin on the server (`kindServer`: its server facet beside the things plugin's): the kind
// (made from Editor by people and agents, a make's first text there before the make answers, empty when the make gave
// none, its input checked; its text retired when it goes, also when its `deleted` runs again), who gets what (a Viewer
// of a document reads it and edits nothing; a Participant edits; a None row denies live; an outsider is not let in; the
// session's agents read and write theirs), the live text (a whole text written as the stretch that differs, merged
// with a person's typing; exact replacements, each old text exactly once, else nothing written; followed live across a
// reload of the plugin), size (2 MiB of UTF-8, counted in bytes, for a server edit; a person's typing bounded in code
// units), a released document collected, and a send's refusals here (not a person, a document living in no session;
// the rest end to end in `send.test.ts`). The old versions' seed and the restart: `old-store.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Context, BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/pi-roam/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { collected } from "../../../test/until.ts";
import { DOCUMENT_BYTES_MAX, type DocumentId, DocumentKind } from "../contract.ts";
import documentsServer from "../server.ts";

/** The Markdown documents plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The Markdown documents plugin's name. */
const DOCUMENTS = "pi.markdown-documents";

/** What Read grants: the tick and the members it gives. */
const READ = ["read", "readText", "send", "text", "textCursors", "textOpen", "textSelect"];

/** What Write grants: the tick and the members it gives. */
const WRITE = ["edit", "textEdit", "write", "writeText"];

/** A small document. */
const MARKDOWN = "# Plan\n\nShip the **first** step.\n";

let n: KindServer<typeof DocumentKind>;

beforeEach(async () => {
	n = await kindServer({ name: DOCUMENTS, root: ROOT, server: documentsServer }, DocumentKind, context);
});

afterEach(() => n.close());

/** A document made in Pi by the test with `MARKDOWN` as its first text. */
const documentIn = (name = "Plan") => n.thingIn(n.pi, name, { markdown: MARKDOWN });

/** A document's held reference as the tests use it. */
type Held = Reference<typeof DocumentKind.contract>;

/** Runs `fn` with document `document` held in Pi by a new Editor there. */
async function asEditor<T>(document: DocumentId, fn: (ref: Held, ctx: Context) => Promise<T>) {
	return n.holding(await n.person("Ann"), n.pi, document, fn);
}

/** Document `document`'s text now, read as the server. */
function textOf(document: DocumentId): Promise<string> {
	return n.host.root(
		async (ctx) =>
			(await (await ctx.get(DocumentKind.contract, { workspace: n.pi, thing: document })).readText!({}, ctx))
				.markdown,
		context,
	);
}

/** What the batches in `log`'s window inserted, in order: each insert's characters (the last of its tuple). */
function inserted(log: NonNullable<Held["text"]>["value"]): string[] {
	return log.rows.flatMap((row) => (row[0] === 0 ? row[4].flatMap(insertOf) : []));
}

/** What `mutation` inserts: its characters, none for a delete. */
function insertOf(
	mutation: Extract<NonNullable<Held["text"]>["value"]["rows"][number], { 0: 0 }>[4][number],
): string[] {
	switch (mutation[0]) {
		case 0:
		case 1:
			return [mutation[3]];
		case 2:
		case 3:
			return [mutation[5]];
		case 4:
			return [];
	}
}

describe("the kind", () => {
	it("is registered by the Markdown documents plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(DocumentKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[DOCUMENTS, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("has a make's first text there once the make answers", async () => {
		const ann = await n.person("Ann");
		const { thing } = await makeThing(
			await n.host.get(Things, {}, context),
			DocumentKind,
			{ workspace: n.pi, name: "Report", input: { markdown: MARKDOWN }, by: { kind: "person", person: ann.person } },
			context,
		);
		// Read at once: the first text is the text's before the make answered, never "" first.
		assert.equal(await textOf(thing), MARKDOWN);
	});

	it("starts a document made without Markdown empty", async () => {
		const empty = await n.thingIn(n.pi, "New", {});
		assert.equal(await textOf(empty), "");
	});

	it("refuses a make whose input is outside its schema", async () => {
		await refused(n.thingIn(n.pi, "Number", { markdown: 1 } as never), "invalid");
	});

	it("retires a document's text when it goes, and only its; its `deleted` may run again", async () => {
		const [document, other] = [await documentIn(), await documentIn("Other")];
		await n.things.remove({ workspace: n.pi, thing: document }, context);
		const { deleted } = await kindHooks(n.host, DocumentKind.name, context);
		await n.host.root((ctx) => deleted!(document, ctx), context);
		assert.equal(await textOf(other), MARKDOWN);
	});
});

describe("who gets what in a document", () => {
	it("leaves Leo, a Viewer of the document, a reader: the text whole, no editing member", async () => {
		const leo = await n.person("Leo");
		const document = await documentIn();
		await n.role(n.pi, document, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, document, async (ref, ctx) => {
			assert.deepEqual([...ref.granted].sort(), READ);
			assert.deepEqual([ref.writeText, ref.edit, ref.textEdit], [undefined, undefined, undefined]);
			assert.equal((await ref.readText!({}, ctx)).markdown, MARKDOWN, "people read Markdown as text");
		});
	});

	it("gives a Participant of the document Write and Read with it", async () => {
		const ben = await n.person("Ben");
		const document = await documentIn();
		await n.role(n.pi, document, { kind: "person", person: ben.person }, "participant");
		assert.deepEqual(await n.granted(ben, n.pi, document), [...READ, ...WRITE].sort());
	});

	it("gives an Editor of Pi Read and Write", async () => {
		const document = await documentIn();
		assert.deepEqual(await n.granted(await n.person("Ann"), n.pi, document), [...READ, ...WRITE].sort());
	});

	it("gives the session's agents Read and Write on a document in their session", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const document = await n.thingIn(s1, "Theirs", { markdown: MARKDOWN });
		const agents = { kind: "worker", session } as const;
		assert.deepEqual(await n.granted(agents, s1, document), [...READ, ...WRITE].sort());
	});

	it("lets in no one without a role where the document is: an outsider is refused", async () => {
		const other = await n.workspace(ids.session("elsewhere"));
		const zed = await n.person("Zed", other);
		const document = await documentIn();
		await refused(n.holding(zed, n.pi, document, async () => {}));
	});

	it("denies Leo once his None row on the document lands: live on the same hold", async () => {
		const leo = await n.person("Leo");
		const document = await documentIn();
		await n.holding(leo, n.pi, document, async (ref, ctx) => {
			assert.notEqual(ref.text, undefined);
			await n.role(n.pi, document, { kind: "person", person: leo.person }, "none");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
	});
});

describe("the live text", () => {
	it("is written whole as the one stretch that differs: only that goes in, as the server's mutations", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await ref.writeText!({ markdown: MARKDOWN.replace("first", "second") }, ctx);
			assert.equal((await ref.readText!({}, ctx)).markdown, MARKDOWN.replace("first", "second"));
			const log = await until(ref.text!, (now) => inserted(now).length > 0, within("the write's row", ctx));
			assert.deepEqual(inserted(log), ["second"]);
		});
	});

	it("applies edits in order to the text now, each old text exactly once; one that doesn't apply writes nothing", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await ref.edit!(
				{
					edits: [
						{ old: "**first**", new: "**second** and **second**" },
						{ old: "# Plan", new: "# The plan" },
					],
				},
				ctx,
			);
			const edited = "# The plan\n\nShip the **second** and **second** step.\n";
			assert.equal((await ref.readText!({}, ctx)).markdown, edited);
			await refused(ref.edit!({ edits: [{ old: "**second**", new: "" }] }, ctx), "invalid", "textNotUnique");
			await refused(
				ref.edit!(
					{
						edits: [
							{ old: "# The plan", new: "" },
							{ old: "absent", new: "" },
						],
					},
					ctx,
				),
				"invalid",
				"textNotFound",
			);
			assert.equal((await ref.readText!({}, ctx)).markdown, edited);
		});
	});

	it("is followed live by a holder across a reload of the plugin", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await n.reload();
			await ref.edit!({ edits: [{ old: "first", new: "reloaded" }] }, ctx);
			assert.match((await ref.readText!({}, ctx)).markdown, /reloaded/);
			await until(ref.text!, (log) => inserted(log).includes("reloaded"), within("the edit in the log", ctx));
		});
	});
});

describe("size", () => {
	it("refuses a server edit past 2 MiB of UTF-8, by its bytes: a make, a whole write, an edit that grows it", async () => {
		// 800,000 characters, under the schema's bound, but 2.4 MB of UTF-8: the check refuses it.
		const euros = "€".repeat(800_000);
		await refused(n.thingIn(n.pi, "Big", { markdown: euros }), "invalid");
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await refused(ref.writeText!({ markdown: euros }, ctx), "invalid", "tooLarge");
			// Just under 2 MiB of UTF-8 in a third as many code units: an edit adding a few bytes is past the bytes only.
			const under = `**x**${"€".repeat((DOCUMENT_BYTES_MAX - 5) / 3)}`;
			await ref.writeText!({ markdown: under }, ctx);
			await refused(ref.edit!({ edits: [{ old: "**x**", new: "a".repeat(20) }] }, ctx), "invalid", "tooLarge");
			assert.equal((await ref.readText!({}, ctx)).markdown.length, under.length);
		});
	});

	it("refuses a person's typing past 2 Mi code units", async () => {
		const document = await n.thingIn(n.pi, "Long", { markdown: "a".repeat(DOCUMENT_BYTES_MAX) });
		await asEditor(document, async (ref, ctx) => {
			const { snapshot, client } = await ref.textOpen!({}, ctx);
			await refused(
				ref.textEdit!(
					{
						lineage: snapshot.lineage,
						client,
						seq: 1,
						mutations: [[2, null, 0, `${client.toString(36)}.0`, 0, "b"]],
					},
					ctx,
				),
				"invalid",
				"textTooLong",
			);
		});
	});
});

describe("a released document", () => {
	it("is collected", async () => {
		const ann = await n.person("Ann");
		const document = await documentIn();
		const refs: WeakRef<object>[] = [];
		await n.holding(ann, n.pi, document, async (ref) => {
			refs.push(new WeakRef(ref), new WeakRef(ref.text!));
		});
		assert.ok(await collected(refs));
	});
});

describe("a send", () => {
	/** One comment whose text was deleted: no anchor to read. */
	const comments = [{ text: "Shorter?" }];

	it("is refused for a document living in no session, with words for people", async () => {
		const document = await documentIn();
		await asEditor(document, (ref, ctx) =>
			refused(ref.send!({ comments, requestId: "r1" }, ctx), "invalid", "noSession"),
		);
	});

	it("is refused for anyone but a person", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const theirs = await n.thingIn(s1, "Theirs", { markdown: MARKDOWN });
		await n.holding({ kind: "worker", session }, s1, theirs, (ref, ctx) =>
			refused(ref.send!({ comments, requestId: "r2" }, ctx), "forbidden"),
		);
	});
});
