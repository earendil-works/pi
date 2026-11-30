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
		type Numbered = { readonly kind: "server" } | { readonly kind: "user"; readonly id: string };
		const backend = async () => sqliteBackend(await openNodeSqliteDatabase(":memory:"));
		const start = async (store: Awaited<ReturnType<typeof openStore>>) => {
			const host = createHost<Numbered>({
				address: hostKind("server")(),
				principal: { kind: "server" },
				principalKey: (principal) => (principal.kind === "user" ? principal.id : principal.kind),
				store,
				onError: () => {},
			});
			await host.load([{ name: "chord.locale.choice", facet: localeChoiceFacet<Numbered>() }], context);
			return host;
		};
		const as = (id: string) => ({ principal: { kind: "user", id } as const });
		const first = await openStore(await backend(), context);
		const seeding = await start(first);
		await seeding.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("de", ctx), context, as("seed"));
		const archive = await exported(first);
		await seeding.close(context);
		await first.close(context);
		// The full window in one fixture instead of 10,000 calls: 10,000 choosers, their keys written as the store wrote
		// the seeding chooser's (whatever it puts around a principal key).
		let seeded = "";
		for (const part of archive) {
			if (part.kind !== "document.revision" || part.content.kind !== "base") continue;
			// The test's own document: `{ picks: { <stored key>: pick } }`.
			seeded = Object.keys((part.content.value as { picks: Record<string, string> }).picks)[0]!;
		}
		const stored = (id: string) => seeded.replace("seed", id);
		const picks = Object.fromEntries(Array.from({ length: 10_000 }, (_, n) => [stored(`id-${n}`), "de"]));
		const full = archive.map((part) =>
			part.kind === "document.revision" && part.content.kind === "base"
				? { ...part, content: { ...part.content, value: { picks } } }
				: part,
		);
		const store = await importStore(await backend(), full, context);
		const server = await start(store);
		const pickOf = (id: string) =>
			server.root(async (ctx) => (await ctx.get(LocaleChoice, {})).pick.value, context, as(id));
		expect(await pickOf("id-0")).toBe("de");
		await server.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("fr", ctx), context, as("42"));
		expect([await pickOf("42"), await pickOf("id-0"), await pickOf("id-1")]).toEqual(["fr", null, "de"]);
		await server.close(context);
		await store.close(context);
	});
});
