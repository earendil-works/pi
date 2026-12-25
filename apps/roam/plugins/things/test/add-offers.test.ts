// What "+ New" offers (`add-offers.ts`): `makes` as offers (narrowed to a kind or an interface; a kind the kinds view
// doesn't know yet left out; an override kind reading "Override here" where one from above applies here, and carrying
// the one in effect from above for its form, never a hidden one; the making table's rows 6, 7, 21 and 22); the sheet's
// parts (Recommended in its order, then Places and Things apart, each by title, each kind once: what Recommended shows,
// they leave out; in Things an interface with more than one offered kind one row named by its heading, its kinds by
// title, one with a single kind that kind's row, none in a sheet narrowed to one kind or interface; the search's words
// at word starts, folded, over both: a kind by its own title, an interface's row by its heading); a place's folded
// configuration kinds out of Things in Configuration, by title (an interface's row there where all its kinds are folded),
// a recommended one in Recommended, a search showing the matching ones in Things, marked; the grouping's work linear in
// the offers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, KindView, ThingListRow, WorkspaceKindView } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { InterfaceOffer } from "@earendil-works/pi-roam/v1/web";
import {
	type Above,
	interfaceOffers,
	isFolded,
	type KindsRead,
	type Offer,
	offersFrom,
	offersOf,
} from "../add-offers.ts";

const offer = (kind: KindName, plugin: string, title: string, face = "", makes: Offer["makes"] = "thing"): Offer => ({
	makes,
	kind,
	plugin: ids.plugin(plugin),
	implements: ids.kind(face),
	title,
	overrides: undefined,
	overriding: false,
});

const DOCUMENT = ids.kind("pi.markdown-documents.document");
const DEFAULTS = ids.kind("pi.sessions.defaults");
const MACHINE = ids.kind("pi.environments.machine");
const TEAM = ids.kind("acme.team.team");
const SESSION = ids.kind("pi.sessions.session");
const RULES = ids.kind("pi.prompt.instructions");
const TOOLS = ids.kind("pi.tools.coding-tools");
const PROVIDER = ids.kind("pi.providers.model-provider");

/** No kind folded: a place that lists configuration with the rest. */
const NONE_FOLDED: ReadonlySet<KindName> = new Set();

describe("the sheet's parts", () => {
	const offers = [
		offer(ids.kind("ssh.host"), "ssh", "SSH host", MACHINE),
		offer(ids.kind("env.device"), "env", "This device", MACHINE),
		offer(ids.kind("env.cloud"), "env", "Cloud box", MACHINE),
		offer(DOCUMENT, "markdown-documents", "Document"),
		offer(ids.kind("check.list"), "check", "Checklist"),
		offer(TEAM, "team", "Team", "", "workspace"),
		offer(SESSION, "sessions", "Session", "", "workspace"),
	];

	/** The interfaces' headings, as the sheet names them. */
	const heading = (name: KindName) => (name === MACHINE ? "Machine" : name === PROVIDER ? "Model provider" : name);

	// Configuration kinds (their page registration says so), and the sheet's offers with them.
	const tools = offer(TOOLS, "tools", "Coding tools");
	const rules = offer(RULES, "prompt", "Instructions");
	const anthropic = offer(ids.kind("pi.providers.anthropic"), "providers", "Anthropic", PROVIDER);
	const openai = offer(ids.kind("pi.providers.openai"), "providers", "OpenAI", PROVIDER);
	const withConfiguration = [...offers, tools, rules, anthropic, openai];
	/** What a session folds: the configuration kinds offered, one of the machine kinds (SSH host) among them. */
	const FOLDED: ReadonlySet<KindName> = new Set([TOOLS, RULES, anthropic.kind, openai.kind, offers[0]!.kind]);

	it("Recommended in its order, then Places and Things apart, each by title, less what Recommended shows: an interface of several one row", () => {
		assert.deepEqual(offersOf(offers, [SESSION, DOCUMENT, ids.kind("not.offered")], NONE_FOLDED, "", heading), {
			recommended: [offers[6], offers[3]],
			places: [offers[5]],
			things: [
				{ kind: "offer", offer: offers[4] },
				{ kind: "interface", name: MACHINE, title: "Machine", offers: [offers[2], offers[0], offers[1]] },
			],
			configuration: [],
		});
	});

	it("an interface with one offered kind is that kind's row; a narrowed sheet groups nothing", () => {
		const one = [offers[0]!, offers[3]!];
		assert.deepEqual(offersOf(one, [], NONE_FOLDED, "", heading).things, [
			{ kind: "offer", offer: offers[3] },
			{ kind: "offer", offer: offers[0] },
		]);
		assert.deepEqual(
			offersOf(offers.slice(0, 3), [], NONE_FOLDED, "", undefined).things.map((choice) => choice.kind),
			["offer", "offer", "offer"],
		);
	});

	it("uses the same numeric key in a narrowed sheet and an interface step, breaking ties by title", () => {
		const machines = offers.slice(0, 3);
		const [ssh, device, cloud] = machines;
		const calls: InterfaceOffer[] = [];
		const sortKey = ({ kind, plugin, title, overriding }: InterfaceOffer) => {
			calls.push({ kind, plugin, title, overriding });
			return kind === device!.kind ? 2 : 10;
		};
		const shown = offersOf(machines, [], NONE_FOLDED, "", undefined, sortKey);
		assert.deepEqual(
			shown.things,
			[device, cloud, ssh].map((offer) => ({ kind: "offer", offer })),
		);
		assert.deepEqual(
			calls,
			machines.map(({ kind, plugin, title, overriding }) => ({ kind, plugin, title, overriding })),
		);
		assert.deepEqual(interfaceOffers(offers, [], MACHINE, sortKey), [device, cloud, ssh]);
		assert.deepEqual(interfaceOffers(offers, [device!.kind], MACHINE, sortKey), [cloud, ssh]);
	});

	it("sorts NaN keys to the end without disturbing finite keys", () => {
		const a = offer(ids.kind("a.a"), "a", "Alpha");
		const b = offer(ids.kind("b.b"), "b", "Beta");
		const c = offer(ids.kind("c.c"), "c", "Gamma");
		const ranks = new Map<KindName, number>([
			[a.kind, 2],
			[b.kind, Number.NaN],
			[c.kind, 1],
		]);
		const shown = offersOf([a, b, c], [], NONE_FOLDED, "", undefined, ({ kind }) => ranks.get(kind) ?? 0);
		assert.deepEqual(
			shown.things,
			[c, a, b].map((offer) => ({ kind: "offer", offer })),
		);
	});

	it("filters Recommended and More alike by the search's words: a kind by its own title, an interface by its heading", () => {
		assert.deepEqual(offersOf(offers, [SESSION, DOCUMENT], NONE_FOLDED, "s", heading), {
			recommended: [offers[6]],
			places: [],
			things: [{ kind: "offer", offer: offers[0] }],
			configuration: [],
		});
		assert.deepEqual(offersOf(offers, [], NONE_FOLDED, "mach", heading).things, [
			{ kind: "interface", name: MACHINE, title: "Machine", offers: [offers[2], offers[0], offers[1]] },
		]);
		assert.deepEqual(offersOf(offers, [SESSION], NONE_FOLDED, "zzz", heading), {
			recommended: [],
			places: [],
			things: [],
			configuration: [],
		});
	});

	it("filters CJK and mixed titles in Recommended, More and interface headings while keeping English prefix-only", () => {
		const kanban = offer(ids.kind("acme.kanban.board"), "kanban", "协作看板 · Kanban");
		const providerA = offer(ids.kind("pi.providers.a"), "providers", "官方模型", PROVIDER);
		const providerB = offer(ids.kind("pi.providers.b"), "providers", "自定义网关", PROVIDER);
		const cjkOffers = [kanban, providerA, providerB];
		const cjkHeading = (name: KindName) => (name === PROVIDER ? "模型提供方 · Model provider" : name);

		for (const query of ["协作", "看板", "Kanban", "kanban", "看板 kan"]) {
			assert.deepEqual(
				offersOf(cjkOffers, [], NONE_FOLDED, query, cjkHeading).things,
				[{ kind: "offer", offer: kanban }],
				query,
			);
		}
		assert.deepEqual(offersOf(cjkOffers, [], NONE_FOLDED, "ban", cjkHeading).things, []);
		assert.deepEqual(offersOf(cjkOffers, [], NONE_FOLDED, "提供方", cjkHeading).things, [
			{ kind: "interface", name: PROVIDER, title: "模型提供方 · Model provider", offers: [providerA, providerB] },
		]);
		assert.deepEqual(offersOf(cjkOffers, [], NONE_FOLDED, "网关", cjkHeading).things, [
			{ kind: "offer", offer: providerB },
		]);
	});

	it("leaves the folded kinds out of Things for Configuration, by title: an interface there where all its kinds are", () => {
		const shown = offersOf(withConfiguration, [SESSION, DOCUMENT], FOLDED, "", heading);
		assert.deepEqual(
			shown.things,
			[
				{ kind: "offer", offer: offers[4] },
				// One of its kinds folded, the others not: its row stays in Things, its step lists them all.
				{ kind: "interface", name: MACHINE, title: "Machine", offers: [offers[2], offers[0], offers[1]] },
			],
			"Things keeps no folded kind",
		);
		assert.deepEqual(
			shown.configuration,
			[
				{ kind: "offer", offer: tools },
				{ kind: "offer", offer: rules },
				{ kind: "interface", name: PROVIDER, title: "Model provider", offers: [anthropic, openai] },
			],
			"the folded kinds in Configuration",
		);
	});

	it("shows a folded kind Recommended here names in Recommended, not in Configuration", () => {
		const shown = offersOf(withConfiguration, [SESSION, TOOLS], FOLDED, "", heading);
		assert.deepEqual(shown.recommended, [offers[6], tools]);
		assert.ok(!shown.configuration.some((choice) => choice.kind === "offer" && choice.offer.kind === TOOLS));
	});

	it("a search ignores the fold: the folded kinds matching show in Things, marked", () => {
		const shown = offersOf(withConfiguration, [], FOLDED, "c", heading);
		assert.deepEqual(
			shown.things,
			[
				{ kind: "offer", offer: offers[4] },
				{ kind: "offer", offer: offers[2] },
				{ kind: "offer", offer: tools },
			],
			"a search shows the folded kinds matching in Things",
		);
		assert.deepEqual(shown.configuration, []);
		assert.deepEqual(
			shown.things.map((choice) => isFolded(choice, FOLDED)),
			[false, false, true],
		);
		const found = offersOf(withConfiguration, [], FOLDED, "model", heading).things;
		assert.deepEqual(
			found.map((choice) => [choice.kind, isFolded(choice, FOLDED)]),
			[["interface", true]],
		);
	});

	it("sorts in work linear in the offers' titles: each title folded once, not per comparison", () => {
		const visits = (count: number) => {
			const many = Array.from({ length: count }, (_, i) => offer(ids.kind(`p.k${i}`), "p", `K${i}`, "face"));
			const iterate = Array.prototype[Symbol.iterator];
			let counted = 0;
			// Counts every array iteration offersOf makes (spreads and for-of loops alike).
			Array.prototype[Symbol.iterator] = function* (this: unknown[]) {
				for (let i = 0; i < this.length; i++) {
					counted += 1;
					yield this[i];
				}
			} as typeof iterate;
			try {
				assert.equal(offersOf(many, [], NONE_FOLDED, "", () => "Face").things.length, 1);
			} finally {
				Array.prototype[Symbol.iterator] = iterate;
			}
			return counted;
		};
		const hundred = visits(100);
		const twoHundred = visits(200);
		assert.ok(twoHundred <= 2.5 * hundred, JSON.stringify({ hundred, twoHundred }));
	});
});

/** A kind as the kinds view gives it: the offers read its plugin, interface and `override` only. */
function kindView(name: KindName, plugin: string, extra: { implements?: KindName; override?: boolean } = {}) {
	// The other fields (ticks, make, versions) are the server's, read by no offer.
	return {
		name,
		plugin: ids.plugin(plugin),
		implements: extra.implements ?? ids.kind(""),
		override: extra.override ?? false,
	} as unknown as KindView;
}

const READ: KindsRead = {
	kinds: {
		[DOCUMENT]: kindView(DOCUMENT, "markdown-documents"),
		[DEFAULTS]: kindView(DEFAULTS, "sessions", { override: true }),
		[RULES]: kindView(RULES, "prompt"),
		[ids.kind("env.cloud")]: kindView(ids.kind("env.cloud"), "env", { implements: MACHINE }),
	},
	workspaceKinds: { [TEAM]: { name: TEAM, plugin: ids.plugin("team") } as unknown as WorkspaceKindView },
};

/** A Defaults row of the place's things list: `from` null lives here. */
function defaults(thing: string, from: string | null, hidden = false): ThingListRow {
	return {
		thing: ids.thing(thing),
		kind: DEFAULTS,
		implements: ids.kind(""),
		name: thing,
		view: null,
		from: from === null ? null : ids.workspace(from),
		level: 0,
		hidden,
		available: true,
		letIn: true,
		fixed: from === "pi",
		kept: null,
		blocked: null,
		shares: false,
		ticks: [],
		places: true,
	};
}

const title = (kind: KindName) => `title of ${kind}`;

/** The place's things list as the offers read it. */
const rowsOf = (...rows: readonly ThingListRow[]): Above => ({ kind: "rows", rows });

const NONE = rowsOf();

describe("makes as offers", () => {
	const piDefaults = defaults("d-pi", "pi");

	it("a thing kind and a workspace kind, each with its plugin; a kind not in the kinds view yet left out", () => {
		const made = offersFrom([DOCUMENT, TEAM, ids.kind("not.yet")], READ, undefined, NONE, title);
		assert.deepEqual(made, [
			{ ...offer(DOCUMENT, "markdown-documents", title(DOCUMENT)) },
			{ ...offer(TEAM, "team", title(TEAM), "", "workspace") },
		]);
	});

	it("narrows to a kind or an interface", () => {
		const all = [DOCUMENT, TEAM, ids.kind("env.cloud")];
		assert.deepEqual(
			offersFrom(all, READ, MACHINE, NONE, title).map(({ kind }) => kind),
			[ids.kind("env.cloud")],
		);
		assert.deepEqual(
			offersFrom(all, READ, TEAM, NONE, title).map(({ kind }) => kind),
			[TEAM],
		);
	});

	it("row 6: Defaults with Pi's above reads Override here and carries Pi's for the form", () => {
		const [made] = offersFrom([DEFAULTS], READ, undefined, rowsOf(piDefaults), title);
		assert.equal(made?.overriding, true);
		assert.equal(made?.overrides, piDefaults.thing);
	});

	it("row 7: one here, Defaults isn't in makes: not offered", () => {
		assert.deepEqual(
			offersFrom([DOCUMENT], READ, undefined, rowsOf(piDefaults, defaults("d-p", null)), title).length,
			1,
		);
	});

	it("row 21: every one above hidden here: plain Defaults, starting from the kind's defaults", () => {
		const rows = [defaults("d-pi", "pi", true), defaults("d-w", "webshop", true)];
		const [made] = offersFrom([DEFAULTS], READ, undefined, rowsOf(...rows), title);
		assert.equal(made?.overriding, false);
		assert.equal(made?.overrides, undefined);
	});

	it("row 22: Pi's shown again in a quiet place: Override here, starting from Pi's, which applies", () => {
		const rows = [piDefaults, defaults("d-w", "webshop", true)];
		const [made] = offersFrom([DEFAULTS], READ, undefined, rowsOf(...rows), title);
		assert.equal(made?.overriding, true);
		assert.equal(made?.overrides, piDefaults.thing);
	});

	it("the place's list refused: an override kind is not offered, never as if nothing applied above", () => {
		assert.deepEqual(
			offersFrom([DEFAULTS, DOCUMENT], READ, undefined, { kind: "unknown" }, title).map(({ kind }) => kind),
			[DOCUMENT],
		);
	});

	it("rows 27, 28: an additive kind (instructions) is a plain row while makes offers it, none where it doesn't", () => {
		const [made] = offersFrom([RULES], READ, undefined, NONE, title);
		assert.deepEqual([made?.kind, made?.overriding, made?.overrides], [RULES, false, undefined]);
		assert.deepEqual(
			offersFrom([DOCUMENT], READ, undefined, NONE, title).map(({ kind }) => kind),
			[DOCUMENT],
		);
	});

	it("none above: plain Defaults, nothing to start from", () => {
		const [made] = offersFrom([DEFAULTS], READ, undefined, NONE, title);
		assert.equal(made?.overriding, false);
		assert.equal(made?.overrides, undefined);
	});
});
