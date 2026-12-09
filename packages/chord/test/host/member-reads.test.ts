// Tests of what an attempt's members read (ERNDL-1242, decision 138): the list rule (a `self.list` value or a
// reference's followed member backs only a followed member: directly, through derives, through a reader's arguments;
// at activation and at a reload's staging), and which readers run only while followed.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, listOf, local, method, obj, str, whileFollowed } from "../../src/contracts/index.ts";
import { defineFacet, type FacetHost, type PluginFacet } from "../../src/host/index.ts";
import type { TestPrincipal } from "../support.ts";
import { followedWorld, Store, serveFollowed } from "./fixtures/followed.ts";

const Note = obj({ id: int(), at: int(), author: str() });

/** A screen whose members each read the board's notes list in another way; `shape` picks the implementation. */
const Screen = local("rule.screen", {
	version: 1,
	params: {},
	members: { rows: listOf(Note), count: int(), size: whileFollowed(int()), total: method(undefined, int()) },
});

type Shape = "plain list" | "plain derive" | "plain reader arguments" | "followed only" | "on over the list";

/** Serves the screen with `shape`: what its plain member `count` reads. */
function serveScreen(h: FacetHost<TestPrincipal>, shape: Shape): void {
	h.serve(Screen, (_params, self) => {
		const store = self.get(Store, {});
		const list = self.list("notes", [[store.notes.of, { board: "b" }]], { first: 2 });
		const size = self.derive([list.value], ([{ rows }]) => rows.length);
		const authors = self.derive([list.value], ([{ rows }]) => ({ authors: rows[0]?.author ?? "" }));
		const names = self.liveQuery(store.names.of, authors, { first: 1 });
		const count =
			shape === "plain list"
				? (list.value as never)
				: shape === "plain derive"
					? size
					: shape === "plain reader arguments"
						? self.derive([names], ([{ rows }]) => rows.length)
						: self.derive([], () => 0);
		if (shape === "on over the list") self.on(list.value, async () => {});
		// The rows with their first author's name: the names read is the list's (a followed member's) too.
		const rows = self.derive([list.value, names], ([{ rows, moreAfter }, found]) => ({
			rows: rows.map((row) => ({ ...row, author: found.rows[0]?.name ?? row.author })),
			moreAfter,
		}));
		return { rows, count, size, total: async () => size.value };
	});
}

/** The facets of a world with the store and the screen of `shape`. */
const facets = (shape: Shape, world: Awaited<ReturnType<typeof followedWorld>>): PluginFacet<TestPrincipal>[] => [
	{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
	{ name: "@test/screen", facet: defineFacet<TestPrincipal>((h) => serveScreen(h, shape)) },
];

const RULE = "a plain member may not read a list or a followed member (mark it listOf or whileFollowed)";

describe("the list rule at activation", () => {
	for (const [shape, list] of [
		["plain list", "notes"],
		["plain derive", "notes"],
		["plain reader arguments", "notes"],
	] as const) {
		it(`breaks an attempt whose plain member reaches a list: ${shape}`, async () => {
			const world = await followedWorld();
			await world.server.reload(facets(shape, world), context);
			await expect(world.server.get(Screen, {}, context)).rejects.toThrow(
				`rule.screen: state member "count" reaches list "${list}": ${RULE}`,
			);
			await world.close();
		});
	}

	for (const shape of ["followed only", "on over the list"] as const) {
		it(`lets a list back followed members and be followed by the object itself: ${shape}`, async () => {
			const world = await followedWorld();
			await world.server.reload(facets(shape, world), context);
			const screen = await world.server.get(Screen, {}, context);
			expect(screen.count.value).toBe(0);
			await world.close();
		});
	}
});

describe("the list rule at a reload's staging", () => {
	it("refuses new code whose plain member reaches a list: the plugin stays on its old code", async () => {
		const world = await followedWorld();
		await world.server.reload(facets("followed only", world), context);
		const screen = await world.server.get(Screen, {}, context);
		const { failed } = await world.server.reload(facets("plain derive", world), context);
		expect(failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining(`rule.screen: state member "count" reaches list "notes": ${RULE}`),
		]);
		expect(screen.count.value).toBe(0);
		await world.close();
	});
});

describe("the list rule over a reference's followed member (decision 138)", () => {
	/** A feed whose `rows` are a list of the store's notes, and a summary that reads them through a reference. */
	const Feed = local("rule.feed", { version: 1, params: {}, members: { rows: listOf(Note) } });
	const Summary = local("rule.summary", {
		version: 1,
		params: {},
		members: { count: int(), shown: whileFollowed(int()) },
	});

	/** The feed and the summary; `plain`: the summary's plain `count` reads the feed's rows, else only `shown` does. */
	const summaryFacets = (
		world: Awaited<ReturnType<typeof followedWorld>>,
		plain: boolean,
	): PluginFacet<TestPrincipal>[] => [
		{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
		{
			name: "@test/summary",
			facet: defineFacet<TestPrincipal>((h) => {
				h.serve(Feed, (_params, self) => ({
					rows: self.list("notes", [[self.get(Store, {}).notes.of, { board: "b" }]], { first: 100 }).value,
				}));
				h.serve(Summary, (_params, self) => {
					const shown = self.derive([self.get(Feed, {}).rows], ([{ rows }]) => rows.length);
					return { count: plain ? shown : self.derive([], () => 0), shown };
				});
			}),
		},
	];

	it("breaks an attempt whose plain member reads a reference's followed member, naming both", async () => {
		const world = await followedWorld();
		await world.server.reload(summaryFacets(world, true), context);
		await expect(world.server.get(Summary, {}, context)).rejects.toThrow(
			`rule.summary: state member "count" reaches followed member "rows" of rule.feed: ${RULE}`,
		);
		await world.close();
	});

	it("lets a followed member read one: the feed's list runs only while the summary's member is watched", async () => {
		const world = await followedWorld();
		await world.server.reload(summaryFacets(world, false), context);
		const summary = await world.server.get(Summary, {}, context);
		await (await world.server.get(Store, {}, context)).add({ board: "b", id: 1, author: "x" }, context);
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
		expect(world.store.reads.on("followed.store:notes")?.size ?? 0).toBe(0);
		expect((await summary.shown.watch(context)).value).toBe(1);
		await world.close();
	});

	it("refuses new code whose plain member reads one at a reload's staging: the plugin stays on its old code", async () => {
		const world = await followedWorld();
		await world.server.reload(summaryFacets(world, false), context);
		const summary = await world.server.get(Summary, {}, context);
		const { failed } = await world.server.reload(summaryFacets(world, true), context);
		expect(failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining(
				`rule.summary: state member "count" reaches followed member "rows" of rule.feed: ${RULE}`,
			),
		]);
		expect(summary.count.value).toBe(0);
		await world.close();
	});
});

describe("readers that run only while followed", () => {
	it("are those only followed members read: the screen's notes and names reads open when it is followed", async () => {
		const world = await followedWorld();
		await world.server.reload(facets("followed only", world), context);
		const screen = await world.server.get(Screen, {}, context);
		const reads = () => world.store.reads.on("followed.store:notes")?.size ?? 0;
		expect(reads()).toBe(0);
		const watch = await screen.size.watch(context);
		expect(reads()).toBeGreaterThan(0);
		await watch.stop();
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
		expect(reads()).toBe(0);
		await world.close();
	});

	it("are not those a plain member reads too: they run for the object's life", async () => {
		const Mixed = local("rule.mixed", {
			version: 1,
			params: {},
			members: { latest: int(), shown: whileFollowed(int()) },
		});
		const world = await followedWorld();
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
				{
					name: "@test/mixed",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(Mixed, (_params, self) => {
							const notes = self.liveQuery(self.get(Store, {}).notes.of, { board: "b" }, { first: 1 });
							const latest = self.derive([notes], ([{ rows }]) => rows[0]?.id ?? 0);
							return { latest, shown: self.derive([notes], ([{ rows }]) => rows.length) };
						}),
					),
				},
			],
			context,
		);
		const mixed = await world.server.get(Mixed, {}, context);
		await (await world.server.get(Store, {}, context)).add({ board: "b", id: 7, author: "x" }, context);
		// Nothing follows `shown`; the read `latest` reads too ran and follows the write.
		expect(mixed.latest.value).toBe(7);
		await world.close();
	});
});
