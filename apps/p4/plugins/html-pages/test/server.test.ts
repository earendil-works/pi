// The HTML pages plugin on the server (`kindServer`: its server facet beside the things plugin's): the kind (made from
// Editor by people and agents, a make's first version written before the commit, its input checked; its versions and
// errors dropped when it goes, also when its `deleted` runs again), who gets what (a Viewer of a page reads and reports
// and writes nothing; a Participant writes), versions (each write the next number, older ones read whole, the newest
// followed live), edits (in order, each old text exactly once, else nothing written), and errors (kept for the newest
// version only, each text once, the first 20; a new version clears them; a report for an older version is dropped; each
// with who reported it and whether they could write the page), and size (2 MiB of UTF-8, counted in bytes).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/p4/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/p4/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { eventually } from "../../../test/until.ts";
import { HtmlPagesKind, HtmlPagesKindV1, PAGE_BYTES_MAX, PAGE_ERRORS_MAX, type PageId } from "../contract.ts";
import pagesServer from "../server.ts";
import { HtmlPagesStore } from "../store.ts";

/** The HTML pages plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The HTML pages plugin's name. */
const PAGES = "pi.html-pages";

/** What Read grants: the tick and the members it gives. */
const READ = ["errors", "frame", "newest", "read", "report"];

/** What Source grants, agents only: the tick and the member it gives. */
const SOURCE = ["readVersion", "source"];

/** What Write grants: the tick and the members it gives. */
const WRITE = ["edit", "write", "writeVersion"];

/** Version `version` of page `page` (its newest when left out), read from the store: people get no HTML. */
async function htmlOf(page: PageId, version?: number): Promise<string> {
	const store = await n.host.get(HtmlPagesStore, {}, context);
	return (await store.read({ page, ...(version === undefined ? {} : { version }) }, context)).html;
}

/** Errors of kind `uncaught` with `texts`, as an open page's bridge reports them. */
const uncaught = (...texts: string[]) => texts.map((text) => ({ kind: "uncaught" as const, text }));

/** A small page. */
const HTML = "<!doctype html><html><head><title>t</title></head><body><p>one</p></body></html>";

let n: KindServer<typeof HtmlPagesKind>;

beforeEach(async () => {
	n = await kindServer({ name: PAGES, root: ROOT, server: pagesServer }, HtmlPagesKind, context);
});

afterEach(() => n.close());

/** Page `page`'s versions as stored, the newest first: their numbers. */
async function stored(page: PageId): Promise<number[]> {
	const store = await n.host.get(HtmlPagesStore, {}, context);
	return (await store.versions.ofPage.page({ page }, 100, context)).items.map(({ version }) => version);
}

/** A page made in Pi by the test with `HTML` as its first version. */
const pageIn = (name = "Chart") => n.thingIn(n.pi, name, { html: HTML });

/** Runs `fn` with page `page` held in Pi by a new Editor there. */
async function asEditor<T>(
	page: PageId,
	fn: (
		ref: Reference<typeof HtmlPagesKind.contract>,
		ctx: Parameters<Parameters<typeof n.holding>[3]>[1],
	) => Promise<T>,
) {
	return n.holding(await n.person("Ann"), n.pi, page, fn);
}

describe("the kind", () => {
	it("is registered by the HTML pages plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(HtmlPagesKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[PAGES, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("writes a make's first version before the commit; refuses an input outside its schema", async () => {
		const ann = await n.person("Ann");
		const { thing } = await makeThing(
			await n.host.get(Things, {}, context),
			HtmlPagesKind,
			{ workspace: n.pi, name: "Report", input: { html: HTML }, by: { kind: "person", person: ann.person } },
			context,
		);
		assert.deepEqual(await stored(thing), [1]);
		await refused(n.thingIn(n.pi, "Empty", { html: "" }), "invalid");
		await refused(n.thingIn(n.pi, "None", {}), "invalid");
	});

	it("drops a page's versions and errors when it goes, and only its; its `deleted` may run again", async () => {
		const [page, other] = [await pageIn(), await pageIn("Other")];
		await asEditor(page, (ref, ctx) => ref.report!({ version: 1, errors: uncaught("boom") }, ctx));
		await n.things.remove({ workspace: n.pi, thing: page }, context);
		await eventually(
			() => stored(page),
			(versions) => versions.length === 0,
		);
		const store = await n.host.get(HtmlPagesStore, {}, context);
		assert.deepEqual((await store.errors.ofPage.page({ page }, 1, context)).items, []);
		const { deleted } = await kindHooks(n.host, HtmlPagesKind.name, context);
		await n.host.root((ctx) => deleted!(page, ctx), context);
		assert.deepEqual(await stored(other), [1]);
	});
});

describe("who gets what in a page", () => {
	it("leaves Leo, a Viewer of the page, a reader who reports: no writing member", async () => {
		const leo = await n.person("Leo");
		const page = await pageIn();
		await n.role(n.pi, page, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, page, async (ref, ctx) => {
			assert.deepEqual([...ref.granted].sort(), READ);
			assert.deepEqual([ref.writeVersion, ref.edit], [undefined, undefined]);
			assert.equal(ref.readVersion, undefined, "no HTML for people: only the sandboxed frame runs it");
			await ref.report!({ version: 1, errors: uncaught("x is not defined") }, ctx);
			const [error] = (await until(ref.errors!, ({ errors }) => errors.length === 1, within("his report", ctx)))
				.errors;
			// Who sent it goes with it: Leo, who may only read the page.
			assert.deepEqual(
				[error?.kind, error?.by, error?.name, error?.writes],
				["uncaught", { kind: "person", person: leo.person }, "Leo", false],
			);
		});
	});

	it("gives an Editor of Pi Read and Write, and no Source (agents' only)", async () => {
		const page = await pageIn();
		assert.deepEqual(await n.granted(await n.person("Ann"), n.pi, page), [...READ, ...WRITE].sort());
	});

	it("gives the session's agents Source besides Read and Write: the HTML as text, for their tools", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const page = await n.thingIn(s1, "Theirs", { html: HTML });
		const agents = { kind: "worker", session } as const;
		assert.deepEqual(await n.granted(agents, s1, page), [...READ, ...SOURCE, ...WRITE].sort());
		const read = await n.holding(agents, s1, page, (ref, ctx) => ref.readVersion!({}, ctx));
		assert.deepEqual([read.version, read.html], [1, HTML]);
	});
});

describe("versions", () => {
	it("numbers each write, keeps every version, and follows the newest live", async () => {
		const page = await pageIn();
		await asEditor(page, async (ref, ctx) => {
			assert.equal(ref.newest!.value.version, 1);
			assert.equal(await ref.writeVersion!({ html: "<p>two</p>" }, ctx), 2);
			await until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx));
		});
		assert.deepEqual(
			[await htmlOf(page, 1), await htmlOf(page, 2), await htmlOf(page)],
			[HTML, "<p>two</p>", "<p>two</p>"],
		);
		await refused(htmlOf(page, 3), "invalid");
		assert.deepEqual(await stored(page), [2, 1]);
	});

	it("applies edits in order to the newest, each old text exactly once; one that doesn't apply writes nothing", async () => {
		const page = await pageIn();
		await asEditor(page, async (ref, ctx) => {
			const version = await ref.edit!(
				{
					edits: [
						{ old: "<p>one</p>", new: "<p>two</p><p>two</p>" },
						{ old: "<title>t</title>", new: "<title>T</title>" },
					],
				},
				ctx,
			);
			assert.equal(version, 2);
			assert.match(await htmlOf(page), /<title>T<\/title><\/head><body><p>two<\/p><p>two<\/p>/);
			await refused(ref.edit!({ edits: [{ old: "<p>two</p>", new: "" }] }, ctx), "invalid");
			await refused(
				ref.edit!(
					{
						edits: [
							{ old: "<title>T</title>", new: "" },
							{ old: "absent", new: "" },
						],
					},
					ctx,
				),
				"invalid",
			);
		});
		assert.deepEqual(await stored(page), [2, 1]);
	});
});

describe("size", () => {
	it("refuses a version past 2 MiB of UTF-8, by its bytes: a make, a write, an edit that grows it; writes nothing", async () => {
		// 800,000 characters, under the schema's bound, but 2.4 MB of UTF-8: the store's check refuses it.
		const euros = "€".repeat(800_000);
		await refused(n.thingIn(n.pi, "Big", { html: euros }), "invalid");
		const page = await pageIn();
		await asEditor(page, async (ref, ctx) => {
			await refused(ref.writeVersion!({ html: euros }, ctx), "invalid", "tooLarge");
			const under = `<b>x</b>${"a".repeat(PAGE_BYTES_MAX - 18)}`;
			assert.equal(await ref.writeVersion!({ html: under }, ctx), 2);
			await refused(ref.edit!({ edits: [{ old: "<b>x</b>", new: "a".repeat(20) }] }, ctx), "invalid", "tooLarge");
		});
		assert.deepEqual(await stored(page), [2, 1]);
	});
});

describe("errors", () => {
	it("keeps the newest version's errors, each text once, the first 20; a new version clears them", async () => {
		const page = await pageIn();
		await asEditor(page, async (ref, ctx) => {
			await ref.report!({ version: 1, errors: uncaught("a", "b", "a") }, ctx);
			await ref.report!({ version: 1, errors: uncaught("b", "c") }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === 3, within("three errors", ctx));
			assert.deepEqual(
				ref.errors!.value.errors.map(({ text }) => text),
				["a", "b", "c"],
			);
			// Ann may write the page: what she reports says so.
			assert.deepEqual(
				ref.errors!.value.errors.map(({ name, writes }) => [name, writes]),
				[
					["Ann", true],
					["Ann", true],
					["Ann", true],
				],
			);
			const many = Array.from({ length: PAGE_ERRORS_MAX }, (_, i) => `e${i}`);
			await ref.report!({ version: 1, errors: uncaught(...many) }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === PAGE_ERRORS_MAX, within("the cap", ctx));
			assert.deepEqual(ref.errors!.value.errors.at(-1)?.text, `e${PAGE_ERRORS_MAX - 4}`);
			await ref.writeVersion!({ html: "<p>fixed</p>" }, ctx);
			await until(ref.errors!, (e) => e.version === 2 && e.errors.length === 0, within("cleared", ctx));
			// A frame still showing version 1 reports into nothing.
			await ref.report!({ version: 1, errors: uncaught("late") }, ctx);
			await ref.report!({ version: 2, errors: uncaught("new") }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === 1, within("version 2's error", ctx));
			assert.deepEqual(
				ref.errors!.value.errors.map(({ text }) => text),
				["new"],
			);
		});
	});
});

describe("a holder of version 1", () => {
	it("reads errors as texts with their times, and reports plain texts, kept as uncaught errors by the reporter", async () => {
		const leo = await n.person("Leo");
		const page = await pageIn();
		await n.role(n.pi, page, { kind: "person", person: leo.person }, "viewer");
		await n.host.root(
			async (ctx) => {
				const old = await ctx.get(HtmlPagesKindV1.contract, { workspace: n.pi, thing: page });
				// A version 1 page's report: plain texts.
				await old.report!({ version: 1, errors: ["x is not defined"] }, ctx);
				const seen = await until(old.errors!, ({ errors }) => errors.length === 1, within("his report", ctx));
				assert.deepEqual(Object.keys(seen.errors[0] ?? {}).sort(), ["at", "text"], "version 1's shape");
				assert.equal(seen.errors[0]?.text, "x is not defined");
			},
			context,
			{ principal: leo },
		);
		await n.holding(leo, n.pi, page, async (ref) => {
			const [error] = ref.errors!.value.errors;
			assert.deepEqual([error?.kind, error?.name, error?.writes], ["uncaught", "Leo", false]);
		});
	});
});
