// The components' page tests' world: a test server with the components probe, a workspace Team right below Pi, the
// page's person (the owner, a member put into Team, or a guest of Team) with the workspace ticks a case names, the
// holds the page sends (counted from its link frames), and the data a case writes through the real things store as
// server code (things, people, groups, switches, ticks), which the things layer's World serves to the page's lists,
// `Locate` and `WhoMay` as it serves them in a Pi.

import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import {
	type CallerKey,
	type Context,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type KindName,
	NotesKind,
	type Party,
	type PersonId,
	type Reference,
	type Source,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { callerKeyOf, type Item } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import type { Without } from "../workspace.ts";

/** Who writes the world's rows. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

/** The probe a component test loads unless it names others. */
const PROBE = ["test/plugins/things-probe"];

/**
 * Who a component test's page is signed in as: the owner, a member put into Team, or a guest of Team (by an invite).
 */
export type Role = "owner" | "member" | "guest";

/** One hold the page sent: its contract and its params (as the frame carries them). */
export type SentHold = { readonly id: number; readonly contract: string; readonly params: string };

/**
 * The writes a page test makes as server code, each through the real things store, which the World serves to the
 * page's lists, `Locate` and `WhoMay` as it serves them in a Pi; a write that names no workspace writes in the default
 * one, a tick that names no party gives the default party.
 */
export type StoreWrites = {
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/**
	 * Makes a thing named `name` of `kind` (notes by default) in `workspace`, with its kind's default ticks but those
	 * `without` names (`{ everyone: "all" }`: only the owner let in); answers its id.
	 */
	thing(
		name: string,
		options?: { readonly kind?: KindName; readonly workspace?: WorkspaceId; readonly without?: Without },
	): Promise<ThingId>;
	/** Makes a person named `name`, put into `workspace`; answers their id. */
	person(name: string, workspace?: WorkspaceId): Promise<PersonId>;
	/** Makes a group named `name` that owners manage, put into `workspace`; answers its id. */
	group(name: string, workspace?: WorkspaceId): Promise<GroupId>;
	/** Makes a workspace of `kind` (a plain one by default) named `name` right below `parent`; answers its id. */
	workspace(name: string, parent: WorkspaceId, kind?: KindName): Promise<WorkspaceId>;
	/** Puts `party` into `workspace`. */
	putIn(party: Party, workspace: WorkspaceId): Promise<void>;
	/** Takes `party` out of `workspace`. */
	takeOut(party: Party, workspace: WorkspaceId): Promise<void>;
	/** Hides `item` in `workspace`: its switch there turned off. */
	hide(item: Item, workspace?: WorkspaceId): Promise<void>;
	/** Gives `party` tick `tick` on `thing` in `workspace`, or withholds it with `gives` false. */
	tick(
		thing: ThingOrWorkspaceId,
		tick: string,
		options?: { readonly party?: Party; readonly workspace?: WorkspaceId; readonly gives?: boolean },
	): Promise<void>;
	/** Renames `target`, a thing or a workspace. */
	rename(target: ThingOrWorkspaceId, name: string): Promise<void>;
};

/** The writes on `page`'s server: `workspace` where a write names none, `party` where a tick names none. */
export function storeWrites(
	page: OpenedPage,
	defaults: { readonly workspace: WorkspaceId; readonly party: Party },
): StoreWrites {
	const store: StoreWrites["store"] = (write) =>
		page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context);
	const here = defaults.workspace;
	return {
		store,
		thing: (name, { kind = NotesKind.name, workspace = here, without } = {}) =>
			store((s, ctx) => s.make({ kind, name, workspace, input: {}, by: BY, without }, ctx)),
		person: (name, workspace = here) =>
			store(async (s, ctx) => {
				const person = await s.createPerson({ name, madeBy: BY }, ctx);
				await s.putParty({ workspace, party: { kind: "person", person }, source: BY }, ctx);
				return person;
			}),
		group: (name, workspace = here) =>
			store(async (s, ctx) => {
				const group = await s.makeGroup({ name, managedBy: { kind: "people" }, outside: false }, ctx);
				await s.putParty({ workspace, party: { kind: "group", group }, source: BY }, ctx);
				return group;
			}),
		workspace: (name, parent, kind = ids.kind("@earendil-works/p4-things.plain")) =>
			store((s, ctx) => s.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, ctx)),
		putIn: async (who, workspace) => {
			await store((s, ctx) => s.putParty({ workspace, party: who, source: BY }, ctx));
		},
		takeOut: async (who, workspace) => {
			await store((s, ctx) => s.removeParty({ workspace, party: who }, ctx));
		},
		hide: async (item, workspace = here) => {
			await store((s, ctx) => s.setSwitch({ workspace, item, shown: false }, ctx));
		},
		tick: async (thing, tick, { party = defaults.party, workspace = here, gives = true } = {}) => {
			await store((s, ctx) => s.setTicks({ source: BY, ticks: [{ workspace, thing, party, tick, gives }] }, ctx));
		},
		rename: async (target, name) => {
			await store((s, ctx) => s.rename({ thing: target, name }, ctx));
		},
	};
}

/** A component test's world: its writes write in Team and give the page's person. */
export type PageWorld = StoreWrites & {
	readonly page: OpenedPage;
	/** Team, the workspace the person is in. */
	readonly team: WorkspaceId;
	/** Pi, the root. */
	readonly pi: WorkspaceId;
	/** The page's person as a party. */
	readonly party: Party;
	/** The page's caller key. */
	readonly callerKey: CallerKey;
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
		/** The test plugins in place of the components probe (one of them the page's root). */
		readonly plugins?: readonly string[];
	} = {},
): Promise<PageWorld> {
	let team = ids.workspace("");
	let pi = ids.workspace("");
	let party: Party = { kind: "everyone" };
	const page = await openPage(
		{
			plugins: options.plugins ?? PROBE,
			leaveOut: ["chrome", "home"],
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
					team = await store.makeWorkspace(
						{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name: "Team", input: {}, by: BY },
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
					return { kind: "person", person: id, name } as const;
				}, ctx),
		},
		context,
	);
	return {
		...storeWrites(page, { workspace: team, party }),
		page,
		team,
		pi,
		party,
		callerKey: callerKeyOf({ kind: "person", person: page.as.person }),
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

/** The page's person for `role`: the machine's owner, a member put into `team` by name, or a guest of `team`. */
async function personAs(
	store: Reference<typeof ThingsStore>,
	role: Role,
	team: WorkspaceId,
	name: string,
	ctx: Context,
): Promise<PersonId> {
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
				{ workspace: team, role: "guest", by: { kind: "person", person: owner } },
				ctx,
			);
			const redeemed = await store.redeemInvite({ link, name }, ctx);
			if (redeemed.kind !== "made") throw new Error(`a guest invite redeemed as ${redeemed.kind}`);
			return redeemed.person;
		}
	}
}

/** What the recorder needs of a page: its browser (an opened page's, or a second browser of the same server). */
export type Paged = { readonly browser: Browser };

/**
 * Records every frame `page`'s links send from its next document on (`sentFrames`, `sentHolds` read them), and
 * installs the gate (`gateFrames`): call before the probe.
 */
export async function recordFrames(page: Paged): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_FRAMES });
}

/**
 * One frame the page's links sent: a hold (its id, contract and params), a release (its hold's id), a call (its id), a
 * follow (its hold's id), or another kind.
 */
export type SentFrame =
	| { readonly kind: "hold"; readonly id: number; readonly contract: string; readonly params: string }
	| { readonly kind: "release"; readonly id: number }
	| { readonly kind: "call"; readonly id: number }
	| { readonly kind: "follow"; readonly id: number }
	| { readonly kind: "other" };

/** The frames `page` sent since `recordFrames` (those the gate let go), in order. */
export async function sentFrames(page: Paged): Promise<readonly SentFrame[]> {
	const frames = await page.browser.evaluate<number[][]>("window.sentFrames ?? []");
	return frames.map((frame) => frameOf(new Uint8Array(frame)));
}

/** The holds `page` sent since `recordFrames`, in order. */
export async function sentHolds(page: Paged): Promise<readonly SentHold[]> {
	return (await sentFrames(page)).flatMap((frame) => (frame.kind === "hold" ? [frame] : []));
}

/** Holds back every frame `page` sends from the first one naming `text` on, until `releaseFrames` (`""`: every one). */
export async function gateFrames(page: OpenedPage, text: string): Promise<void> {
	await page.browser.evaluate(`void (window.gate.match = ${JSON.stringify(text)})`);
}

/** The frames the gate holds back now, in order. */
export async function heldFrames(page: OpenedPage): Promise<readonly SentFrame[]> {
	const frames = await page.browser.evaluate<number[][]>("window.gate.held.map(([, , bytes]) => bytes)");
	return frames.map((frame) => frameOf(new Uint8Array(frame)));
}

/** Waits until the gate holds a frame back. */
export function gatedFrames(page: OpenedPage): Promise<void> {
	return page.browser.wait("window.gate.held.length > 0");
}

/**
 * Sends the frames the gate held back, in order, and holds back no more; with `count`, only the first `count` of them,
 * the rest (and every frame after them) still held.
 */
export async function releaseFrames(page: OpenedPage, count?: number): Promise<void> {
	await page.browser.evaluate(`window.releaseGate(${count ?? ""})`);
}

/**
 * What the page runs before its own scripts: every frame its links send, kept as bytes in `window.sentFrames`; and the
 * gate: from the first frame naming `window.gate.match` on, frames are held back in order until `releaseGate(count?)`.
 */
const RECORD_FRAMES = `window.sentFrames = []; window.gate = { match: undefined, held: [] };
const send = WebSocket.prototype.send;
const bytesOf = (data) => typeof data === "string" ? new TextEncoder().encode(data)
	: ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
WebSocket.prototype.send = function (data) {
	const bytes = bytesOf(data);
	const gate = window.gate;
	if (gate.held.length > 0 || (gate.match !== undefined && new TextDecoder().decode(bytes).includes(gate.match))) {
		gate.held.push([this, data, Array.from(bytes)]);
		return;
	}
	window.sentFrames.push(Array.from(bytes));
	return send.call(this, data);
};
window.releaseGate = (count) => {
	const held = window.gate.held.splice(0, count ?? window.gate.held.length);
	if (window.gate.held.length === 0) window.gate.match = undefined;
	for (const [socket, data, bytes] of held) {
		window.sentFrames.push(bytes);
		send.call(socket, data);
	}
};`;

/**
 * Chord's binary link codec (`packages/chord/src/link/binary.ts`), as far as counting needs it: a frame's first byte
 * is its kind (its index in `KINDS`: hold 1, release 2, call 3, follow 19) with flags in its three high bits (an
 * origin, a trace, old work), and the next field of a hold, a release, a call and a follow is an id (the hold's; the
 * call's), an unsigned LEB128 varint. A hold goes on with its contract's name (a length-prefixed string), its version
 * (a varint), its fingerprint (`FINGERPRINT` bytes) and its params (a part: its length doubled, plus one when
 * deflated, then its text).
 */
const KIND_BITS = 0x1f;
const HOLD = 1;
const RELEASE = 2;
const CALL = 3;
const FOLLOW = 19;
const FINGERPRINT = 8;

/**
 * One frame read: a release's, a call's and a follow's id; a hold's id, its contract's name and its params as JSON,
 * read field by field (any byte of an id, a version or a fingerprint may look like text).
 */
function frameOf(bytes: Uint8Array): SentFrame {
	const kind = (bytes[0] ?? 0) & KIND_BITS;
	const [id, afterId] = varint(bytes, 1);
	if (kind === RELEASE) return { kind: "release", id };
	if (kind === CALL) return { kind: "call", id };
	if (kind === FOLLOW) return { kind: "follow", id };
	if (kind !== HOLD) return { kind: "other" };
	const [nameLength, nameAt] = varint(bytes, afterId);
	const [, afterVersion] = varint(bytes, nameAt + nameLength);
	const [prefix, paramsAt] = varint(bytes, afterVersion + FINGERPRINT);
	if (prefix % 2 === 1) return { kind: "other" }; // deflated params: a page's holds send none this big
	const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));
	return { kind: "hold", id, contract: text(nameAt, nameLength), params: text(paramsAt, prefix / 2) };
}

/** The varint at `at` of `bytes`, and where the next field starts. */
function varint(bytes: Uint8Array, at: number): readonly [number, number] {
	let value = 0;
	let scale = 1;
	let next = at;
	for (; next < bytes.length; next++) {
		const byte = bytes[next]!;
		value += (byte & 0x7f) * scale;
		scale *= 0x80;
		if (byte < 0x80) return [value, next + 1];
	}
	return [value, next];
}

/** The roles every component case runs as. */
const ROLES: readonly Role[] = ["owner", "member", "guest"];

/** How a page is drawn: its viewport and the system's colour scheme. */
export type Look = { readonly viewport: Viewport; readonly colorScheme: "light" | "dark" };

/** The pages every component case is drawn on: the desktop's and the phone's widths, each light and dark. */
export const LOOKS: readonly Look[] = [
	{ viewport: DESKTOP, colorScheme: "light" },
	{ viewport: DESKTOP, colorScheme: "dark" },
	{ viewport: PHONE, colorScheme: "light" },
	{ viewport: PHONE, colorScheme: "dark" },
];

/**
 * The test matrix of a component (testing.md, "UI tests"): `check` on a world of its own for each role (owner,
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

/**
 * Records every value attribute `name` takes on the page's elements from its next document on (`attributeValues` reads
 * them), however briefly: on an element inserted with it (or inside what was inserted, or removed), and each value it
 * is set to, so a form a component renders and replaces before the browser paints is seen too. Call before the probe.
 */
export async function recordAttribute(page: OpenedPage, name: string): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: recordAttributeScript(name) });
}

/**
 * The values attribute `name` took since `recordAttribute`'s document: each distinct value once, in no defined order
 * (an inserted subtree is read as it is when its records are read, so values set in one task can come in another
 * order).
 */
export function attributeValues(page: OpenedPage, name: string): Promise<readonly string[]> {
	return page.browser.evaluate(`window.attributeValues?.[${JSON.stringify(name)}] ?? []`);
}

/**
 * What the page runs before its own scripts for `recordAttribute`: a `MutationObserver` on the whole document from its
 * start. A node inserted and removed again before its records are read is in both lists, its subtree whole, and an
 * attribute's earlier value is its record's `oldValue`, so nothing the page rendered between two records is missed.
 */
function recordAttributeScript(name: string): string {
	return `(() => {
	const name = ${JSON.stringify(name)};
	const seen = ((window.attributeValues ??= {})[name] = []);
	const note = (value) => {
		if (value !== null && !seen.includes(value)) seen.push(value);
	};
	const within = (node) => {
		if (node.nodeType !== Node.ELEMENT_NODE) return;
		note(node.getAttribute(name));
		for (const element of node.querySelectorAll("[" + name + "]")) note(element.getAttribute(name));
	};
	new MutationObserver((records) => {
		for (const record of records)
			if (record.type === "attributes") {
				note(record.oldValue);
				note(record.target.getAttribute(name));
			} else for (const node of [...record.addedNodes, ...record.removedNodes]) within(node);
	}).observe(document, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: [name],
		attributeOldValue: true,
	});
})();`;
}
