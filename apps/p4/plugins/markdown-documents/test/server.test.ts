// The Markdown documents plugin on the server (`kindServer`: its server facet beside the things plugin's): the kind
// (made from Editor by people and agents, a make's first version written before the commit, empty when the make gave
// none, its input checked; its versions dropped when it goes, also when its `deleted` runs again), who gets what (a
// Viewer of a document reads it whole and writes nothing; a Participant writes; a None row denies live; an outsider is
// not let in; the session's agents read and write theirs), versions (each write the next number, older ones read
// whole, the newest followed live, across a reload of the plugin; a whole write from an older `base` refused, one with
// none refused; line breaks stored as `\n`), edits (in order, each old text exactly once, else nothing written), size
// (2 MiB of UTF-8, counted in bytes), the cost of a new version for its holders, a released document collected, a save
// address refused to an agent, and a send's refusals here (not a person, a document living in no session; the rest end
// to end in `send.test.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/p4/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/p4/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { collected, eventually } from "../../../test/until.ts";
import { DOCUMENT_BYTES_MAX, type DocumentId, DocumentKind } from "../contract.ts";
import documentsServer from "../server.ts";
import { DocumentsStore } from "../store.ts";

/** The Markdown documents plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The Markdown documents plugin's name. */
const DOCUMENTS = "pi.markdown-documents";

/** What Read grants: the tick and the members it gives. */
const READ = ["newest", "read", "readVersion", "send"];

/** What Write grants: the tick and the members it gives. */
const WRITE = ["edit", "saveUrl", "write", "writeVersion"];

/** A small document. */
const MARKDOWN = "# Plan\n\nShip the **first** step.\n";

let n: KindServer<typeof DocumentKind>;

beforeEach(async () => {
	n = await kindServer({ name: DOCUMENTS, root: ROOT, server: documentsServer }, DocumentKind, context);
});

afterEach(() => n.close());

/** Document `document`'s versions as stored, the newest first: their numbers. */
async function stored(document: DocumentId): Promise<number[]> {
	const store = await n.host.get(DocumentsStore, {}, context);
	return (await store.versions.ofDocument.page({ document }, 100, context)).items.map(({ version }) => version);
}

/** A document made in Pi by the test with `MARKDOWN` as its first version. */
const documentIn = (name = "Plan") => n.thingIn(n.pi, name, { markdown: MARKDOWN });

/** Runs `fn` with document `document` held in Pi by a new Editor there. */
async function asEditor<T>(
	document: DocumentId,
	fn: (
		ref: Reference<typeof DocumentKind.contract>,
		ctx: Parameters<Parameters<typeof n.holding>[3]>[1],
	) => Promise<T>,
) {
	return n.holding(await n.person("Ann"), n.pi, document, fn);
}

describe("the kind", () => {
	it("is registered by the Markdown documents plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(DocumentKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[DOCUMENTS, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("writes a make's first version before the commit", async () => {
		const ann = await n.person("Ann");
		const { thing } = await makeThing(
			await n.host.get(Things, {}, context),
			DocumentKind,
			{ workspace: n.pi, name: "Report", input: { markdown: MARKDOWN }, by: { kind: "person", person: ann.person } },
			context,
		);
		assert.deepEqual(await stored(thing), [1]);
	});

	it("starts a document made without Markdown at an empty version 1", async () => {
		const empty = await n.thingIn(n.pi, "New", {});
		await asEditor(empty, async (ref, ctx) => {
			assert.deepEqual(await ref.readVersion!({}, ctx).then(({ version, markdown }) => [version, markdown]), [
				1,
				"",
			]);
		});
	});

	it("refuses a make whose input is outside its schema", async () => {
		await refused(n.thingIn(n.pi, "Number", { markdown: 1 } as never), "invalid");
	});

	it("drops a document's versions when it goes, and only its; its `deleted` may run again", async () => {
		const [document, other] = [await documentIn(), await documentIn("Other")];
		await asEditor(document, (ref, ctx) => ref.writeVersion!({ markdown: "two", base: 1 }, ctx));
		await n.things.remove({ workspace: n.pi, thing: document }, context);
		await eventually(
			() => stored(document),
			(versions) => versions.length === 0,
		);
		const { deleted } = await kindHooks(n.host, DocumentKind.name, context);
		await n.host.root((ctx) => deleted!(document, ctx), context);
		assert.deepEqual(await stored(other), [1]);
	});
});

describe("who gets what in a document", () => {
	it("leaves Leo, a Viewer of the document, a reader: the Markdown whole, no writing member", async () => {
		const leo = await n.person("Leo");
		const document = await documentIn();
		await n.role(n.pi, document, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, document, async (ref, ctx) => {
			assert.deepEqual([...ref.granted].sort(), READ);
			assert.deepEqual([ref.writeVersion, ref.edit], [undefined, undefined]);
			assert.equal((await ref.readVersion!({}, ctx)).markdown, MARKDOWN, "people read Markdown as text");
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
			assert.notEqual(ref.newest, undefined);
			await n.role(n.pi, document, { kind: "person", person: leo.person }, "none");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
	});
});

describe("versions", () => {
	it("numbers each write, keeps every version, and follows the newest live", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			assert.equal(ref.newest!.value.version, 1);
			assert.equal(await ref.writeVersion!({ markdown: "two", base: 1 }, ctx), 2);
			await until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx));
			const [first, second, newest] = [
				await ref.readVersion!({ version: 1 }, ctx),
				await ref.readVersion!({ version: 2 }, ctx),
				await ref.readVersion!({}, ctx),
			];
			assert.deepEqual([first.markdown, second.markdown, newest.version], [MARKDOWN, "two", 2]);
			await refused(ref.readVersion!({ version: 3 }, ctx), "invalid", "noVersion");
		});
		assert.deepEqual(await stored(document), [2, 1]);
	});

	it("writes whole from the newest `base`; refuses one from an older version, writing nothing", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			assert.equal(await ref.writeVersion!({ markdown: "Ann's", base: 1 }, ctx), 2);
			// Ben started from version 1 too: his save would undo Ann's.
			await refused(ref.writeVersion!({ markdown: "Ben's", base: 1 }, ctx), "invalid", "notNewest");
			assert.equal((await ref.readVersion!({}, ctx)).markdown, "Ann's");
		});
		assert.deepEqual(await stored(document), [2, 1]);
	});

	it("refuses a whole write that names no base, writing nothing: what came since would be undone", async () => {
		const document = await documentIn();
		await asEditor(document, (ref, ctx) => refused(ref.writeVersion!({ markdown: "mine" } as never, ctx), "invalid"));
		assert.deepEqual(await stored(document), [1]);
	});

	it("stores line breaks as `\\n`: the page's offsets are in the text its renderer reads", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await ref.writeVersion!({ markdown: "A\r\n\r\nBeta\rGamma", base: 1 }, ctx);
			assert.equal((await ref.readVersion!({}, ctx)).markdown, "A\n\nBeta\nGamma");
		});
	});

	it("follow the newest for a holder across a reload of the plugin", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await n.reload();
			await ref.writeVersion!({ markdown: "after the reload", base: 1 }, ctx);
			await until(ref.newest!, ({ version }) => version === 2, within("version 2 after the reload", ctx));
		});
	});

	it("applies edits in order to the newest, each old text exactly once; one that doesn't apply writes nothing", async () => {
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			const version = await ref.edit!(
				{
					edits: [
						{ old: "**first**", new: "**second** and **second**" },
						{ old: "# Plan", new: "# The plan" },
					],
				},
				ctx,
			);
			assert.equal(version, 2);
			assert.equal(
				(await ref.readVersion!({}, ctx)).markdown,
				"# The plan\n\nShip the **second** and **second** step.\n",
			);
			await refused(ref.edit!({ edits: [{ old: "**second**", new: "" }] }, ctx), "invalid", "editNotUnique");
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
				"editNotFound",
			);
		});
		assert.deepEqual(await stored(document), [2, 1]);
	});
});

describe("size", () => {
	it("refuses a version past 2 MiB of UTF-8, by its bytes: a make, a write, an edit that grows it; writes nothing", async () => {
		// 800,000 characters, under the schema's bound, but 2.4 MB of UTF-8: the store's check refuses it.
		const euros = "€".repeat(800_000);
		await refused(n.thingIn(n.pi, "Big", { markdown: euros }), "invalid");
		const document = await documentIn();
		await asEditor(document, async (ref, ctx) => {
			await refused(ref.writeVersion!({ markdown: euros, base: 1 }, ctx), "invalid", "tooLarge");
			const under = `**x**${"a".repeat(DOCUMENT_BYTES_MAX - 5)}`;
			assert.equal(await ref.writeVersion!({ markdown: under, base: 1 }, ctx), 2);
			await refused(ref.edit!({ edits: [{ old: "**x**", new: "a".repeat(20) }] }, ctx), "invalid", "tooLarge");
		});
		assert.deepEqual(await stored(document), [2, 1]);
	});
});

describe("the cost of a new version", () => {
	it("is one run of the newest's query however many hold the document", async () => {
		const persons = [await n.person("Ann"), await n.person("Ben"), await n.person("Cy")];
		const document = await documentIn();
		const holders = await n.holders(persons, n.pi, document);
		try {
			const [ann] = holders.held;
			const before = n.count("chord.query.runs");
			await ann!.ref.writeVersion!({ markdown: "two", base: 1 }, ann!.ctx);
			await Promise.all(
				holders.held.map(({ ref, ctx }) =>
					until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx)),
				),
			);
			assert.equal(n.count("chord.query.runs") - before, 1, "one shared live query, run once");
		} finally {
			await holders.release();
		}
	});
});

describe("a released document", () => {
	it("is collected", async () => {
		const ann = await n.person("Ann");
		const document = await documentIn();
		const refs: WeakRef<object>[] = [];
		await n.holding(ann, n.pi, document, async (ref) => {
			refs.push(new WeakRef(ref), new WeakRef(ref.newest!));
		});
		assert.ok(await collected(refs));
	});
});

describe("a save address", () => {
	it("is refused to an agent: a page saves for a person's sign-in", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const theirs = await n.thingIn(s1, "Theirs", { markdown: MARKDOWN });
		await n.holding({ kind: "worker", session }, s1, theirs, (ref, ctx) =>
			refused(ref.saveUrl!({ base: 1 }, ctx), "forbidden", "noSignIn"),
		);
	});
});

describe("a send", () => {
	/** One comment on the start of `MARKDOWN`. */
	const comments = [{ start: 0, end: 6, text: "Shorter?" }];

	it("is refused for a document living in no session, with words for people", async () => {
		const document = await documentIn();
		await asEditor(document, (ref, ctx) =>
			refused(ref.send!({ version: 1, comments, requestId: "r1" }, ctx), "invalid", "noSession"),
		);
	});

	it("is refused for anyone but a person", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const theirs = await n.thingIn(s1, "Theirs", { markdown: MARKDOWN });
		await n.holding({ kind: "worker", session }, s1, theirs, (ref, ctx) =>
			refused(ref.send!({ version: 1, comments, requestId: "r2" }, ctx), "forbidden"),
		);
	});
});
