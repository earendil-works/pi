// Tests of the active theme of a client (slice 11 §4b) and of theme choices on the server: a client follows the
// `Themes` registry, its principal's `ThemeChoice` and its mode; choices are kept per principal across restarts.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	createHost,
	defineFacet,
	followActiveTheme,
	hostKind,
	local,
	memoryLinkPair,
	openStore,
	sqliteBackend,
	type Theme,
	ThemeChoice,
	type ThemePick,
	Themes,
	themeChoiceFacet,
	themesFacet,
} from "../../src/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";

type TestPrincipal = { readonly kind: "server" } | { readonly kind: "user"; readonly id: string };

const COLORS = {
	accent: "#111111",
	bg: "#000000",
	fg: "#ffffff",
	muted: "#888888",
	error: "#f00",
	warning: "#ff0",
	success: "#0f0",
};

const theme = (id: string, mode: Theme["mode"]): Theme => ({ id, name: id, mode, colors: COLORS });

/** An object contributing a theme it changes. */
const Switching = local("test.switching", { version: 1, params: {}, members: {} });

/** A server with theme choices, and a client of `user` with themes `themes` contributed by a plugin, connected. */
async function setup(user: string, themes: readonly Theme[]) {
	const { server, client, connect } = await offline(user, themes);
	connect();
	return { server, client };
}

/** As `setup`, but the client connects at `connect`; the server keeps its store, closed by `close`. */
async function offline(user: string, themes: readonly Theme[]) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const server = createHost<TestPrincipal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		store,
		onError: () => {},
	});
	await server.load([{ name: "chord.themes.choice", facet: themeChoiceFacet<TestPrincipal>() }], context);
	const client = createHost<TestPrincipal>({ onError: () => {} });
	await client.load(
		[
			{ name: "chord.themes", facet: themesFacet<TestPrincipal>() },
			...themes.map((each, index) => ({
				name: `@test/theme-${index}`,
				facet: defineFacet<TestPrincipal>((_host, self) => self.contribute(Themes, each)),
			})),
		],
		context,
	);
	const connect = (): void => {
		const [mine, theirs] = memoryLinkPair();
		server.accept(theirs, { principal: { kind: "user", id: user } }, context);
		client.connect(mine, { principal: { kind: "server" } }, context);
	};
	const close = async (): Promise<void> => {
		await client.close(context);
		await server.close(context);
		await store.close(context);
	};
	return { server, client, connect, close };
}

/** Waits until `check` holds. */
async function until(check: () => boolean): Promise<void> {
	for (let index = 0; index < 200 && !check(); index++) await new Promise((resolve) => setTimeout(resolve, 5));
	expect(check()).toBe(true);
}

describe("following the active theme", () => {
	it("follows the registry, the principal's pick and the mode", async () => {
		const { server, client } = await setup("ada", [
			theme("night", "dark"),
			theme("dusk", "dark"),
			theme("paper", "light"),
		]);
		const seen: string[] = [];
		const follower = await followActiveTheme(client, "dark", (active) => seen.push(active.id), context);
		await until(() => seen.at(-1) === "night");
		const choice = await client.get(ThemeChoice, {}, context);
		await choice.choose({ dark: "dusk", light: null }, context);
		await until(() => seen.at(-1) === "dusk");
		follower.setMode("light");
		expect(seen.at(-1)).toBe("paper");
		follower.stop();
		choice.release();
		await client.close(context);
		await server.close(context);
	});

	it("writes the theme at every later pick, also one that keeps it", async () => {
		const { server, client } = await setup("ada", [theme("night", "dark"), theme("paper", "light")]);
		const seen: string[] = [];
		const follower = await followActiveTheme(client, "dark", (active) => seen.push(active.id), context);
		// The follower's hold was placed on the link before this one: its pick is applied when this resolves.
		const choice = await client.get(ThemeChoice, {}, context);
		await until(() => seen.at(-1) === "night");
		const count = seen.length;
		// A pick for the other mode: the active (dark) theme stays `night`, and `changed` is called as for every change.
		await choice.choose({ dark: null, light: "paper" }, context);
		await until(() => seen.length > count);
		expect(seen.slice(count)).toEqual(["night"]);
		follower.stop();
		choice.release();
		await client.close(context);
		await server.close(context);
	});

	it("applies the principal's pick made before the follower starts", async () => {
		const { server, client } = await setup("ada", [theme("night", "dark"), theme("dusk", "dark")]);
		const choice = await client.get(ThemeChoice, {}, context);
		await choice.choose({ dark: "dusk", light: null }, context);
		const seen: string[] = [];
		const follower = await followActiveTheme(client, "dark", (active) => seen.push(active.id), context);
		await until(() => seen.at(-1) === "dusk");
		follower.stop();
		choice.release();
		await client.close(context);
		await server.close(context);
	});

	it("writes only the fallback and the first theme at a start without a pick (cost guard)", async () => {
		const starts: Array<{ readonly stored: ThemePick | undefined; readonly writes: readonly string[] }> = [
			// With a stored pick, the third write shows that the follower applied it before `get` below resolved.
			{ stored: { dark: "dusk", light: null }, writes: ["chord.dark", "night", "dusk"] },
			// Without one, that applied pick writes nothing.
			{ stored: undefined, writes: ["chord.dark", "night"] },
		];
		for (const { stored, writes } of starts) {
			const { server, client, connect, close } = await offline("ada", [
				theme("night", "dark"),
				theme("dusk", "dark"),
			]);
			if (stored !== undefined) {
				await server.root(async (ctx) => (await ctx.get(ThemeChoice, {})).choose(stored, ctx), context, {
					principal: { kind: "user", id: "ada" },
				});
			}
			const seen: string[] = [];
			const follower = await followActiveTheme(client, "dark", (active) => seen.push(active.id), context);
			connect();
			// The follower's hold was placed on the link before this one: its pick is applied when this resolves.
			const choice = await client.get(ThemeChoice, {}, context);
			expect(seen).toEqual(writes);
			follower.stop();
			choice.release();
			await close();
		}
	});

	it("writes the theme at every later registry change, also one that keeps it", async () => {
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const plugins = [
			{ name: "chord.themes", facet: themesFacet<TestPrincipal>() },
			{
				name: "@test/night",
				facet: defineFacet<TestPrincipal>((_host, self) => self.contribute(Themes, theme("night", "dark"))),
			},
		];
		await client.load(plugins, context);
		const seen: string[] = [];
		const follower = await followActiveTheme(client, "dark", (active) => seen.push(active.id), context);
		seen.length = 0;
		await client.reload(
			[
				...plugins,
				{
					name: "@test/paper",
					facet: defineFacet<TestPrincipal>((_host, self) => self.contribute(Themes, theme("paper", "light"))),
				},
			],
			context,
		);
		await until(() => seen.length > 0);
		expect(seen).toEqual(["night"]);
		follower.stop();
		await client.close(context);
	});

	it("rejects with the error of a writer that throws while it starts, and writes nothing after", async () => {
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const plugins = (id: string) => [
			{ name: "chord.themes", facet: themesFacet<TestPrincipal>() },
			{
				name: "@test/theme",
				facet: defineFacet<TestPrincipal>((_host, self) => self.contribute(Themes, theme(id, "dark"))),
			},
		];
		await client.load(plugins("one"), context);
		const error = new Error("the writer failed");
		const seen: string[] = [];
		await expect(
			followActiveTheme(
				client,
				"dark",
				(active) => {
					seen.push(active.id);
					if (active.id === "one") throw error;
				},
				context,
			),
		).rejects.toBe(error);
		expect(seen).toEqual(["chord.dark", "one"]);
		// The caller has no follower to stop: the registry change after the rejection reaches nobody.
		await client.reload(plugins("two"), context);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(seen).toEqual(["chord.dark", "one"]);
		await client.close(context);
	});

	it("takes a registry change its writer makes while it starts", async () => {
		let set: ((value: Theme) => void) | undefined;
		const client = createHost<TestPrincipal>({ onError: () => {} });
		await client.load(
			[
				{ name: "chord.themes", facet: themesFacet<TestPrincipal>() },
				{
					name: "@test/switching",
					facet: defineFacet<TestPrincipal>((host) =>
						host.serve(Switching, (_params, self) => {
							const contributed = self.writable(theme("one", "dark"));
							set = (value) => contributed.set(value);
							self.contribute(Themes, contributed);
							return {};
						}),
					),
				},
			],
			context,
		);
		await client.get(Switching, {}, context);
		const seen: string[] = [];
		const follower = await followActiveTheme(
			client,
			"dark",
			(active) => {
				seen.push(active.id);
				// Synchronously, from the write of the registry's first value: after the follower started its watch, before the
				// watch's first delivery.
				if (active.id === "one") set?.(theme("two", "dark"));
			},
			context,
		);
		await until(() => seen.at(-1) === "two");
		follower.stop();
		await client.close(context);
	});

	it("writes nothing after stop, wherever the stop falls while the pick is fetched", async () => {
		const late: string[] = [];
		for (let turns = 0; turns < 64; turns++) {
			const { server, client, connect, close } = await offline("ada", [
				theme("night", "dark"),
				theme("dusk", "dark"),
			]);
			await server.root(
				async (ctx) => (await ctx.get(ThemeChoice, {})).choose({ dark: "dusk", light: null }, ctx),
				context,
				{ principal: { kind: "user", id: "ada" } },
			);
			let stopped = false;
			const follower = await followActiveTheme(
				client,
				"dark",
				(active) => {
					if (stopped) late.push(`${turns}: ${active.id}`);
				},
				context,
			);
			connect();
			for (let turn = 0; turn < turns; turn++) await Promise.resolve();
			stopped = true;
			follower.stop();
			await new Promise((resolve) => setTimeout(resolve, 0));
			await close();
		}
		expect(late).toEqual([]);
	});
});

describe("theme choices", () => {
	it("refuse an id over 128 characters (Opus M4, Fable L7)", async () => {
		const { server, client } = await setup("ada", []);
		const choice = await client.get(ThemeChoice, {}, context);
		await expect(choice.choose({ dark: "x".repeat(129), light: null }, context)).rejects.toMatchObject({
			code: "invalid",
		});
		await choice.choose({ dark: "x".repeat(128), light: null }, context);
		choice.release();
		await client.close(context);
		await server.close(context);
	});

	it("are kept per principal", async () => {
		const { server, client } = await setup("ada", []);
		const choice = await client.get(ThemeChoice, {}, context);
		expect(choice.pick.value).toEqual({ dark: null, light: null });
		await choice.choose({ dark: "dusk", light: "paper" }, context);
		await until(() => choice.pick.value.dark === "dusk");
		const other = createHost<TestPrincipal>({ onError: () => {} });
		await other.load([], context);
		const [mine, theirs] = memoryLinkPair();
		server.accept(theirs, { principal: { kind: "user", id: "grace" } }, context);
		other.connect(mine, { principal: { kind: "server" } }, context);
		const graces = await other.get(ThemeChoice, {}, context);
		expect(graces.pick.value).toEqual({ dark: null, light: null });
		choice.release();
		graces.release();
		await other.close(context);
		await client.close(context);
		await server.close(context);
	});
});
