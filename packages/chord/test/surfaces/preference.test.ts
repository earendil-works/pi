// Tests of a preference the server keeps per principal (decision "Messages and languages in the app kit" (3), the theme
// choice's pattern): each principal's pick, `none` before a choice, kept in the server's store across a restart, keyed
// by the host's principal key (ERNDL-1320): one pick per person on all their sign-ins.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	createHost,
	hostKind,
	importStore,
	int,
	LocaleChoice,
	localeChoiceFacet,
	memoryLinkPair,
	openStore,
	sqliteBackend,
} from "../../src/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { preferenceContract, preferenceFacet } from "../../src/surfaces/preference.ts";
import { exported } from "../support.ts";

type TestPrincipal =
	| { readonly kind: "server" }
	| { readonly kind: "user"; readonly id: string; readonly signIn?: string };

/** A user's key without the sign-in: a person is one caller on every device. */
const personKey = (principal: TestPrincipal) => (principal.kind === "user" ? `user:${principal.id}` : principal.kind);

const Zoom = preferenceContract("test.zoom.choice", int({ min: 50, max: 200 }));

/**
 * A server keeping zoom picks in the store at `path` (keyed by `principalKey`, else canonical JSON), and a client of
 * each of `users`.
 */
async function setup(
	path: string,
	users: readonly (string | Extract<TestPrincipal, { kind: "user" }>)[],
	principalKey?: (principal: TestPrincipal) => string,
) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const server = createHost<TestPrincipal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		principalKey,
		store,
		onError: () => {},
	});
	await server.load(
		[{ name: "test.zoom", facet: preferenceFacet<TestPrincipal>(Zoom, "test.zoom.picks", int(), 100) }],
		context,
	);
	const clients = await Promise.all(
		users.map(async (user) => {
			const client = createHost<TestPrincipal>({ principalKey, onError: () => {} });
			await client.load([], context);
			const [mine, theirs] = memoryLinkPair();
			server.accept(theirs, { principal: typeof user === "string" ? { kind: "user", id: user } : user }, context);
			client.connect(mine, { principal: { kind: "server" } }, context);
			return client;
		}),
	);
	const close = async () => {
		for (const client of clients) await client.close(context);
		await server.close(context);
		await store.close(context);
	};
	return { clients, close };
}

/** Waits until `check` holds. */
async function until(check: () => boolean): Promise<void> {
	for (let index = 0; index < 200 && !check(); index++) await new Promise((resolve) => setTimeout(resolve, 5));
	expect(check()).toBe(true);
}

describe("a preference per principal", () => {
	it("is none before a choice and each principal's own after", async () => {
		const dir = await mkdtemp(join(tmpdir(), "preference-"));
		const { clients, close } = await setup(join(dir, "store.db"), ["ada", "grace"]);
		const [ada, grace] = await Promise.all(clients.map((client) => client.get(Zoom, {}, context)));
		expect([ada!.pick.value, grace!.pick.value]).toEqual([100, 100]);
		await ada!.choose(150, context);
		await until(() => ada!.pick.value === 150);
		expect(grace!.pick.value).toBe(100);
		await expect(grace!.choose(500, context)).rejects.toMatchObject({ code: "invalid" });
		await close();
		await rm(dir, { recursive: true, force: true });
	});

	it("is kept in the server's store across a restart", async () => {
		const dir = await mkdtemp(join(tmpdir(), "preference-"));
		const first = await setup(join(dir, "store.db"), ["ada"]);
		const choice = await first.clients[0]!.get(Zoom, {}, context);
		await choice.choose(120, context);
		await first.close();
		const second = await setup(join(dir, "store.db"), ["ada"]);
		const again = await second.clients[0]!.get(Zoom, {}, context);
		expect(again.pick.value).toBe(120);
		await second.close();
		await rm(dir, { recursive: true, force: true });
	});

	it("is one pick per principal key: two sign-ins of one person share it", async () => {
		const dir = await mkdtemp(join(tmpdir(), "preference-"));
		const laptop = { kind: "user", id: "ada", signIn: "s1" } as const;
		const phone = { kind: "user", id: "ada", signIn: "s2" } as const;
		const { clients, close } = await setup(join(dir, "store.db"), [laptop, phone, "grace"], personKey);
		const [onLaptop, onPhone, grace] = await Promise.all(clients.map((client) => client.get(Zoom, {}, context)));
		await onLaptop!.choose(150, context);
		await until(() => onPhone!.pick.value === 150);
		expect([onLaptop!.pick.value, grace!.pick.value]).toEqual([150, 100]);
		await close();
		const again = await setup(join(dir, "store.db"), [{ kind: "user", id: "ada", signIn: "s3" }], personKey);
		expect((await again.clients[0]!.get(Zoom, {}, context)).pick.value).toBe(150);
		await again.close();
		await rm(dir, { recursive: true, force: true });
	});

	it("is the canonical JSON's without a key function: two sign-ins are two principals", async () => {
		const dir = await mkdtemp(join(tmpdir(), "preference-"));
		const laptop = { kind: "user", id: "ada", signIn: "s1" } as const;
		const phone = { kind: "user", id: "ada", signIn: "s2" } as const;
		const { clients, close } = await setup(join(dir, "store.db"), [laptop, phone]);
		const [onLaptop, onPhone] = await Promise.all(clients.map((client) => client.get(Zoom, {}, context)));
		await onLaptop!.choose(150, context);
		await until(() => onLaptop!.pick.value === 150);
		expect(onPhone!.pick.value).toBe(100);
		await close();
		await rm(dir, { recursive: true, force: true });
	});

	it("keeps the last 10,000 choosers whatever their keys spell: a numeric key is no earliest chooser", async () => {
		const seeded = await seededArchive();
		// The full window in one fixture instead of 10,000 calls: 10,000 choosers, their keys written as the store wrote
		// the seeding chooser's (whatever it puts around a principal key).
		const stored = (id: string) => seeded.key.replace("seed", id);
		const picks = Object.fromEntries(Array.from({ length: 10_000 }, (_, n) => [stored(`id-${n}`), "de"]));
		const { pickOf, choose, close } = await localeServer(await withPicks(seeded.archive, picks), byId);
		expect(await pickOf("id-0")).toBe("de");
		await choose("42", "fr");
		expect([await pickOf("42"), await pickOf("id-0"), await pickOf("id-1")]).toEqual(["fr", null, "de"]);
		await close();
	});

	it("reads no pick stored before the host's key (ERNDL-1320): old picks reset once, never reach another principal", async () => {
		// An app keying profiles by JSON of its own: profile "notes" is `{"id":"local:notes",...}`, which is what the
		// old store wrote for profile "local:notes" (its canonical JSON) and for nobody of this app now.
		const profileKey = (principal: Numbered) =>
			principal.kind === "user" ? JSON.stringify({ id: `local:${principal.id}`, kind: "user" }) : principal.kind;
		const seeded = await seededArchive();
		const legacy = { '{"id":"local:notes","kind":"user"}': "fr", '{"id":"notes","kind":"user"}': "de" };
		const custom = await localeServer(await withPicks(seeded.archive, legacy), profileKey);
		expect([await custom.pickOf("notes"), await custom.pickOf("local:notes")]).toEqual([null, null]);
		await custom.close();
		const canonical = await localeServer(await withPicks(seeded.archive, legacy), undefined);
		expect([await canonical.pickOf("notes"), await canonical.pickOf("local:notes")]).toEqual([null, null]);
		await canonical.close();
	});
});

type Numbered = { readonly kind: "server" } | { readonly kind: "user"; readonly id: string };

/** A user's key as their id. */
const byId = (principal: Numbered) => (principal.kind === "user" ? principal.id : principal.kind);

/** A store on a new `:memory:` database. */
async function memoryStore() {
	return await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
}

/** A server serving the locale choice over `store` with `principalKey`: a user's pick, a choice, and its close. */
async function localeServer(
	store: Awaited<ReturnType<typeof openStore>>,
	principalKey: ((principal: Numbered) => string) | undefined,
) {
	const host = createHost<Numbered>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		principalKey,
		store,
		onError: () => {},
	});
	await host.load([{ name: "chord.locale.choice", facet: localeChoiceFacet<Numbered>() }], context);
	const as = (id: string) => ({ principal: { kind: "user", id } as const });
	return {
		pickOf: (id: string) => host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).pick.value, context, as(id)),
		choose: (id: string, pick: string) =>
			host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose(pick, ctx), context, as(id)),
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

/** The archive of a store where user `seed` chose German (keyed by id), and the key its pick was stored under. */
async function seededArchive() {
	const store = await memoryStore();
	const seeding = await localeServer(store, byId);
	await seeding.choose("seed", "de");
	const archive = await exported(store);
	await seeding.close();
	let key = "";
	for (const part of archive) {
		if (part.kind !== "document.revision" || part.content.kind !== "base") continue;
		// The archive's one document: `{ picks: { <stored key>: pick } }`.
		key = Object.keys((part.content.value as { picks: Record<string, string> }).picks)[0]!;
	}
	return { archive, key };
}

/** A store imported from `archive`, its picks document holding `picks`. */
async function withPicks(archive: Awaited<ReturnType<typeof exported>>, picks: Record<string, string>) {
	const parts = archive.map((part) =>
		part.kind === "document.revision" && part.content.kind === "base"
			? { ...part, content: { ...part.content, value: { picks } } }
			: part,
	);
	return await importStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), parts, context);
}
