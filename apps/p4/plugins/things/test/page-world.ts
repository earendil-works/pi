// The components' page tests' world: a test server with the things fixtures and the components probe, a workspace
// Team right below Pi, a person (the page's) put into it with the workspace ticks a case names, and the writes a case
// makes through the things store (as server code) and through the fixtures (the lists, `Locate`, `WhoMay`).

import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type ManagedRow,
	type Party,
	type Reference,
	type Source,
} from "@earendil-works/p4/v1";
import { DESKTOP, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { ThingsStore } from "../contract.server.ts";

/** Who writes the world's rows. */
const BY: Source = { kind: "plugin", plugin: "test" };

/** The plugins every component test loads. */
const PLUGINS = ["test/plugins/things-fixtures", "test/plugins/things-probe"];

/** A component test's world. */
export type PageWorld = {
	readonly page: OpenedPage;
	/** Team, the workspace the person is in. */
	readonly team: string;
	/** Pi, the root. */
	readonly pi: string;
	/** The page's person as a party. */
	readonly party: Party;
	/** The page's caller key (`callerKey`). */
	readonly caller: string;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/** Runs `write` with the fixtures. */
	fixtures<T>(write: (fixtures: Reference<typeof Fixtures>, ctx: Context) => Promise<T>): Promise<T>;
	/** Admits the page's person to list object `list` with `params` and gives it `rows`. */
	list(list: string, params: Readonly<Record<string, string | boolean>>, rows: readonly unknown[]): Promise<void>;
	/** Waits until `selector` matches, then whether `expression` holds is the caller's to check. */
	shows(selector: string): Promise<void>;
	/** Whether `selector` matches nothing. */
	gone(selector: string): Promise<boolean>;
	/** Opens the components probe with `probe` and its params, on Team unless `w` names another. */
	probe(probe: string, params?: Readonly<Record<string, string>>): Promise<void>;
	close(): Promise<void>;
};

/** A world whose person `name` is put into Team with Team's workspace ticks `ticks`. */
export async function pageWorld(
	options: {
		readonly name?: string;
		readonly ticks?: readonly string[];
		readonly viewport?: Viewport;
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<PageWorld> {
	let team = "";
	let pi = "";
	let party: Party = { kind: "everyone" };
	const page = await openPage(
		{
			plugins: PLUGINS,
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
					team = await store.makeWorkspace(
						{ kind: "things.plain", workspace: pi, name: "Team", input: {}, by: BY },
						ctx,
					);
					const name = options.name ?? "Anna";
					const id = await store.createPerson({ name, madeBy: BY }, ctx);
					party = { kind: "person", person: id };
					await store.putParty({ workspace: team, party, source: BY }, ctx);
					const ticks = options.ticks ?? [];
					if (ticks.length > 0)
						await store.setTicks(
							{
								source: BY,
								ticks: ticks.map((tick) => ({ workspace: team, thing: team, party, tick, gives: true })),
							},
							ctx,
						);
					return { kind: "person", id, name } as const;
				}, ctx),
		},
		context,
	);
	return {
		page,
		team,
		pi,
		party,
		caller: `person:${page.as.id}`,
		store: (write) => page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context),
		fixtures: (write) => page.server.host.root(async (ctx) => write(await ctx.get(Fixtures, {}), ctx), context),
		list: async (list, params, rows) => {
			await page.server.host.root(async (ctx) => {
				const fixtures = await ctx.get(Fixtures, {});
				await fixtures.rows({ list, params, caller: `person:${page.as.id}`, rows: [...rows] }, ctx);
				await fixtures.admit({ list, params, caller: `person:${page.as.id}`, admitted: true }, ctx);
			}, context);
		},
		shows: (selector) => page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		gone: (selector) => page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}) === null`),
		probe: (probe, params = {}) =>
			page.open(
				`/w/${params.w ?? team}?${new URLSearchParams({ probe, w: params.w ?? team, ...params }).toString()}`,
			),
		close: () => page.close(context),
	};
}

/** A thing row (a management row) of kind notes named `name`, with `fields` over the defaults. */
export function thingRow(thing: string, name: string, fields: Partial<ManagedRow> = {}): ManagedRow {
	return {
		thing,
		kind: "notes.notes",
		implements: "",
		name,
		sort: name.toLowerCase(),
		view: null,
		from: { kind: "here" },
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		onlyHere: false,
		...fields,
	};
}
