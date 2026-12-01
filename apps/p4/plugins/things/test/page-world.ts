// The components' page tests' world: a test server with the things fixtures and the components probe, a workspace
// Team right below Pi, the page's person (the owner, a member put into Team, or a guest of Team) with the workspace
// ticks a case names, the holds the page sends (counted from its link frames), and the writes a case
// makes through the things store (as server code) and through the fixtures (the lists, `Locate`, `WhoMay`).

import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type ManagedRow,
	type Party,
	type Reference,
	type Source,
} from "@earendil-works/p4/v1";
import { DESKTOP, type OpenedPage, openPage, PHONE, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { ThingsStore } from "../contract.server.ts";

/** Who writes the world's rows. */
const BY: Source = { kind: "plugin", plugin: "test" };

/** The plugins every component test loads. */
const PLUGINS = ["test/plugins/things-fixtures", "test/plugins/things-probe"];

/** Who a component test's page is signed in as: the owner, a member put into Team, or a guest of Team (by an invite). */
export type Role = "owner" | "member" | "guest";

/** One hold the page sent: its contract and its params (as the frame carries them). */
export type SentHold = { readonly contract: string; readonly params: string };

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
	/**
	 * Records every frame the page's links send from the next document on (`holds` reads them): call before the probe.
	 */
	recordFrames(): Promise<void>;
	/** The holds the page sent since `recordFrames`, in order. */
	holds(): Promise<readonly SentHold[]>;
	/** Opens the components probe with `probe` and its params, on Team unless `w` names another. */
	probe(probe: string, params?: Readonly<Record<string, string>>): Promise<void>;
	close(): Promise<void>;
};

/**
 * A world whose page is signed in as `role` (a member by default): the owner (every tick by the owner route), a member
 * `name` put into Team, or a guest of Team (redeeming a guest invite); given Team's workspace ticks `ticks` besides.
 */
export async function pageWorld(
	options: {
		readonly name?: string;
		readonly role?: Role;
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
			leaveOut: ["chrome"],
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
					const id = await personAs(store, options.role ?? "member", team, name, ctx);
					party = { kind: "person", person: id };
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
		recordFrames: () => recordFrames(page),
		holds: () => sentHolds(page),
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

/** The page's person for `role`: the machine's owner, a member put into `team` by name, or a guest of `team`. */
async function personAs(
	store: Reference<typeof ThingsStore>,
	role: Role,
	team: string,
	name: string,
	ctx: Context,
): Promise<string> {
	switch (role) {
		case "owner":
			return (await store.machineOwner({}, ctx)).person;
		case "member": {
			const id = await store.createPerson({ name, madeBy: BY }, ctx);
			await store.putParty({ workspace: team, party: { kind: "person", person: id }, source: BY }, ctx);
			return id;
		}
		case "guest": {
			const owner = (await store.machineOwner({}, ctx)).person;
			const link = await store.createInvite(
				{ workspace: team, name, role: "guest", by: { kind: "person", person: owner } },
				ctx,
			);
			const redeemed = await store.redeemInvite({ link }, ctx);
			if (redeemed.kind !== "made") throw new Error(`a guest invite redeemed as ${redeemed.kind}`);
			return redeemed.person;
		}
	}
}

/**
 * Records every frame `page`'s links send from its next document on (`sentHolds` reads them): call before the probe.
 */
export async function recordFrames(page: OpenedPage): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_FRAMES });
}

/** The holds `page` sent since `recordFrames`, in order. */
export async function sentHolds(page: OpenedPage): Promise<readonly SentHold[]> {
	return holdsOf(await page.browser.evaluate<string[]>("window.sentFrames ?? []"));
}

/** What the page runs before its own scripts: every frame its links send, kept in `window.sentFrames`. */
const RECORD_FRAMES = `window.sentFrames = []; const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) {
	window.sentFrames.push(typeof data === "string" ? data : new TextDecoder().decode(data));
	return send.call(this, data);
};`;

/**
 * The holds among `frames`: a hold frame starts with its opcode (1), then the hold's id, its contract's name and its
 * params as JSON (Chord's link frames; read here only for counting).
 */
export function holdsOf(frames: readonly string[]): readonly SentHold[] {
	return frames.flatMap((frame) => {
		if (frame.charCodeAt(0) !== 1) return [];
		const contract = /[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+/.exec(frame)?.[0];
		const start = frame.indexOf("{");
		const end = frame.indexOf("}\u0006");
		if (contract === undefined || start === -1 || end === -1) return [];
		return [{ contract, params: frame.slice(start, end + 1) }];
	});
}

/** The roles every component case runs as. */
const ROLES: readonly Role[] = ["owner", "member", "guest"];

/** The pages every component case is drawn on: the desktop's and the phone's widths, each light and dark. */
const LOOKS: readonly { readonly viewport: Viewport; readonly colorScheme: "light" | "dark" }[] = [
	{ viewport: DESKTOP, colorScheme: "light" },
	{ viewport: DESKTOP, colorScheme: "dark" },
	{ viewport: PHONE, colorScheme: "light" },
	{ viewport: PHONE, colorScheme: "dark" },
];

/**
 * The test matrix of a component (testing.md, "Every case"): `check` on a world of its own for each role (owner,
 * member, guest) at each width, light and dark, one `it` each; every case ends with a screenshot (`SHOTS`) and with
 * nothing logged as an error by the page or reported by the server.
 */
export function onEveryPage(
	component: string,
	check: (w: PageWorld, role: Role) => Promise<void>,
	options: { readonly ticks?: readonly string[] } = {},
): void {
	for (const role of ROLES)
		for (const { viewport, colorScheme } of LOOKS) {
			const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
			it(`${component} as the ${role} (${look})`, async () => {
				const w = await pageWorld({ role, viewport, colorScheme, ticks: options.ticks });
				try {
					await check(w, role);
					await w.page.browser.screenshot(join(SHOTS, `${component}-${role}-${look.replace(", ", "-")}.png`));
					assert.deepEqual(w.page.browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});
		}
}
