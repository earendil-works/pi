// The save route (`save.ts`) end to end, on a test server with a real sign-in: a Participant's page saves a version
// through the address `saveUrl` answers, 1.2 MiB and the whole 2 MiB alike (past what one call carries over the page's
// link); the address is good for one save; a stale base is refused 409 with the store's words; a body past 2 MiB 413, no
// UTF-8 400; a person who lost Write by the time the address is used 403; a leading U+FEFF kept as the Markdown's own.
// Nothing is written by a refused save.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, type Role, type WorkspaceId } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_PLACES,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { DOCUMENT_BYTES_MAX, type DocumentId, DocumentKind } from "../contract.ts";

let t: TestServer;
let store: TestThings;
let pi: WorkspaceId;
let anna: PagePerson;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES] }, context);
	anna = await machineOwner(t, context);
	store = await thingsStore(t.host, context);
	pi = store.pi;
});

after(() => t?.close(context));

/** A document made in Pi by Anna, with `markdown` as its first version. */
function documentIn(markdown = "# Plan"): Promise<DocumentId> {
	const by = { kind: "person", person: anna.person } as const;
	return t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ workspace: pi, name: "Plan", input: { markdown }, by },
					ctx,
				)
			).thing,
		context,
	);
}

/** Someone given `role` on `document`. */
async function someone(document: DocumentId, role: Role): Promise<PagePerson> {
	const who = await person(t, { name: `P${role}`, in: [] }, context);
	await setRole(document, who, role);
	return who;
}

/** Gives `who` `role` on `document`, as Anna. */
function setRole(document: DocumentId, who: PagePerson, role: Role): Promise<unknown> {
	const by = { kind: "person", person: anna.person } as const;
	const party = { kind: "person", person: who.person } as const;
	return store.setRole({ workspace: pi, thing: document, party, role, source: by, by }, context);
}

/** `who`'s save address of `document` from `base`, asked as a real sign-in of theirs (the address uses it). */
function saveUrl(who: P4Principal & { kind: "person" }, document: DocumentId, base: number): Promise<string> {
	return t.host.root(async (ctx) => {
		const issued = await (await ctx.get(SignIns, {})).issue(
			{ person: who.person, name: who.name, provider: "test", subject: who.person, label: "test", kind: "browser" },
			ctx,
		);
		return t.host.root(
			async (mine) =>
				(await (await mine.get(DocumentKind.contract, { workspace: pi, thing: document })).saveUrl!({ base }, mine))
					.url,
			ctx,
			{ principal: { ...who, signIn: issued.signIn } },
		);
	}, context);
}

/** A PUT of `body` to `url`: its status and its JSON (`null` for an answer in words: a refusal of the route's own). */
async function put(url: string, body: string | Uint8Array<ArrayBuffer>): Promise<{ status: number; json: unknown }> {
	const response = await fetch(`http://127.0.0.1:${t.port}${url}`, { method: "PUT", body: new Blob([body]) });
	if (response.headers.get("content-type")?.startsWith("application/json") === true) {
		return { status: response.status, json: await response.json() };
	}
	await response.text();
	return { status: response.status, json: null };
}

/** The newest version of `document`, read as the server: its number and Markdown. */
function newest(document: DocumentId): Promise<{ version: number; markdown: string }> {
	return t.host.root(async (ctx) => {
		const read = await (await ctx.get(DocumentKind.contract, { workspace: pi, thing: document })).readVersion!(
			{},
			ctx,
		);
		return { version: read.version, markdown: read.markdown };
	}, context);
}

describe("the save route", () => {
	it("saves a Participant's version through their save address, 1.2 MiB and the whole 2 MiB alike", async () => {
		const document = await documentIn();
		const ben = await someone(document, "participant");
		const large = "a".repeat(1.2 * 1024 * 1024);
		assert.deepEqual(await put(await saveUrl(ben, document, 1), large), { status: 200, json: { version: 2 } });
		const whole = "b".repeat(DOCUMENT_BYTES_MAX);
		assert.deepEqual(await put(await saveUrl(ben, document, 2), whole), { status: 200, json: { version: 3 } });
		assert.equal((await newest(document)).markdown.length, DOCUMENT_BYTES_MAX);
	});

	it("takes an address once: a second save through it is refused, writing nothing", async () => {
		const document = await documentIn();
		const url = await saveUrl(anna, document, 1);
		assert.equal((await put(url, "two")).status, 200);
		assert.notEqual((await put(url, "again")).status, 200);
		assert.equal((await newest(document)).version, 2);
	});

	it("refuses a stale base 409, with the store's words", async () => {
		const document = await documentIn();
		const [first, second] = [await saveUrl(anna, document, 1), await saveUrl(anna, document, 1)];
		assert.equal((await put(first, "Ann's")).status, 200);
		const refused = await put(second, "Ben's");
		assert.equal(refused.status, 409);
		assert.equal((refused.json as { details: { message: { key: string } } }).details.message.key, "notNewest");
		assert.equal((await newest(document)).markdown, "Ann's");
	});

	it("refuses a body past 2 MiB 413, writing nothing", async () => {
		const document = await documentIn();
		assert.equal((await put(await saveUrl(anna, document, 1), "c".repeat(DOCUMENT_BYTES_MAX + 1))).status, 413);
		assert.equal((await newest(document)).version, 1);
	});

	it("refuses a body that is no UTF-8 400, writing nothing", async () => {
		const document = await documentIn();
		assert.equal((await put(await saveUrl(anna, document, 1), new Uint8Array([0xc3, 0x28]))).status, 400);
		assert.equal((await newest(document)).version, 1);
	});

	it("refuses a person who lost Write by the time the address is used 403, writing nothing", async () => {
		const document = await documentIn();
		const ben = await someone(document, "participant");
		const url = await saveUrl(ben, document, 1);
		await setRole(document, ben, "viewer");
		assert.equal((await put(url, "late")).status, 403);
		assert.equal((await newest(document)).version, 1);
	});

	it("keeps a leading U+FEFF: it is the Markdown's own", async () => {
		const document = await documentIn();
		assert.equal((await put(await saveUrl(anna, document, 1), "\uFEFF# Plan")).status, 200);
		assert.equal((await newest(document)).markdown, "\uFEFF# Plan");
	});
});
