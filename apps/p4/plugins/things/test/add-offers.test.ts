// What "+ New" offers (`add-offers.ts`): `makes` as offers (narrowed to a kind or an interface; a kind the kinds view
// doesn't know yet left out; an override kind reading "Override here" where one from above applies here, and carrying
// the one in effect from above for its form, never a hidden one; the making table's rows 6, 7, 21 and 22); the sheet's
// parts (Recommended in its order, then Places and Things apart, each by title, each kind once: what Recommended shows,
// they leave out; in Things an interface with more than one offered kind one row named by its heading, its kinds by
// title, one with a single kind that kind's row, none in a sheet narrowed to one kind or interface; the search's words
// at word starts, folded, over both: a kind by its own title, an interface's row by its heading); the grouping's work
// linear in the offers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ThingListRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type Above, type KindsRead, type Offer, offersFrom, offersOf } from "../add-offers.ts";
import type { KindView, WorkspaceKindView } from "../kinds-view.ts";

const offer = (kind: KindName, plugin: string, title: string, face = "", makes: Offer["makes"] = "thing"): Offer => ({
	makes,
	kind,
	plugin: ids.plugin(plugin),
	implements: ids.kind(face),
	title,
	overrides: undefined,
	overriding: false,
});

const NOTES = ids.kind("pi.notes.notes");
const DEFAULTS = ids.kind("pi.sessions.defaults");
const MACHINE = ids.kind("pi.environments.machine");
const PLAIN = ids.kind("pi.things.plain");
const SESSION = ids.kind("pi.sessions.session");
const RULES = ids.kind("pi.prompt.instructions");

describe("the sheet's parts", () => {
	const offers = [
		offer(ids.kind("ssh.host"), "ssh", "SSH host", MACHINE),
		offer(ids.kind("env.device"), "env", "This device", MACHINE),
		offer(ids.kind("env.cloud"), "env", "Cloud box", MACHINE),
		offer(NOTES, "notes", "Notes"),
		offer(ids.kind("check.list"), "check", "Checklist"),
		offer(PLAIN, "things", "Plain workspace", "", "workspace"),
		offer(SESSION, "sessions", "Session", "", "workspace"),
	];

	/** The interfaces' headings, as the sheet names them. */
	const heading = (name: KindName) => (name === MACHINE ? "Machine" : name);

	it("Recommended in its order, then Places and Things apart, each by title, less what Recommended shows: an interface of several one row", () => {
		assert.deepEqual(offersOf(offers, [SESSION, NOTES, ids.kind("not.offered")], "", heading), {
			recommended: [offers[6], offers[3]],
			places: [offers[5]],
			things: [
				{ kind: "offer", offer: offers[4] },
				{ kind: "interface", name: MACHINE, title: "Machine", offers: [offers[2], offers[0], offers[1]] },
			],
		});
	});

	it("an interface with one offered kind is that kind's row; a narrowed sheet groups nothing", () => {
		const one = [offers[0]!, offers[3]!];
		assert.deepEqual(offersOf(one, [], "", heading).things, [
			{ kind: "offer", offer: offers[3] },
			{ kind: "offer", offer: offers[0] },
		]);
		assert.deepEqual(
			offersOf(offers.slice(0, 3), [], "", undefined).things.map((choice) => choice.kind),
			["offer", "offer", "offer"],
		);
	});

	it("filters Recommended and More alike by the search's words: a kind by its own title, an interface by its heading", () => {
		assert.deepEqual(offersOf(offers, [SESSION, NOTES], "s", heading), {
			recommended: [offers[6]],
			places: [],
			things: [{ kind: "offer", offer: offers[0] }],
		});
		assert.deepEqual(offersOf(offers, [], "mach", heading).things, [
			{ kind: "interface", name: MACHINE, title: "Machine", offers: [offers[2], offers[0], offers[1]] },
		]);
		assert.deepEqual(offersOf(offers, [SESSION], "zzz", heading), { recommended: [], places: [], things: [] });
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
				assert.equal(offersOf(many, [], "", () => "Face").things.length, 1);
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
		onePerPlace: false,
	} as unknown as KindView;
}

const READ: KindsRead = {
	kinds: {
		[NOTES]: kindView(NOTES, "notes"),
		[DEFAULTS]: kindView(DEFAULTS, "sessions", { override: true }),
		[RULES]: kindView(RULES, "prompt"),
		[ids.kind("env.cloud")]: kindView(ids.kind("env.cloud"), "env", { implements: MACHINE }),
	},
	workspaceKinds: { [PLAIN]: { name: PLAIN, plugin: ids.plugin("things") } as unknown as WorkspaceKindView },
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
		shares: false,
		ticks: [],
	};
}

const title = (kind: KindName) => `title of ${kind}`;

/** The place's things list as the offers read it. */
const rowsOf = (...rows: readonly ThingListRow[]): Above => ({ kind: "rows", rows });

const NONE = rowsOf();

describe("makes as offers", () => {
	const piDefaults = defaults("d-pi", "pi");

	it("a thing kind and a workspace kind, each with its plugin; a kind not in the kinds view yet left out", () => {
		const made = offersFrom([NOTES, PLAIN, ids.kind("not.yet")], READ, undefined, NONE, title);
		assert.deepEqual(made, [
			{ ...offer(NOTES, "notes", title(NOTES)) },
			{ ...offer(PLAIN, "things", title(PLAIN), "", "workspace") },
		]);
	});

	it("narrows to a kind or an interface", () => {
		const all = [NOTES, PLAIN, ids.kind("env.cloud")];
		assert.deepEqual(
			offersFrom(all, READ, MACHINE, NONE, title).map(({ kind }) => kind),
			[ids.kind("env.cloud")],
		);
		assert.deepEqual(
			offersFrom(all, READ, PLAIN, NONE, title).map(({ kind }) => kind),
			[PLAIN],
		);
	});

	it("row 6: Defaults with Pi's above reads Override here and carries Pi's for the form", () => {
		const [made] = offersFrom([DEFAULTS], READ, undefined, rowsOf(piDefaults), title);
		assert.equal(made?.overriding, true);
		assert.equal(made?.overrides, piDefaults.thing);
	});

	it("row 7: one here, Defaults isn't in makes: not offered", () => {
		assert.deepEqual(
			offersFrom([NOTES], READ, undefined, rowsOf(piDefaults, defaults("d-p", null)), title).length,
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
			offersFrom([DEFAULTS, NOTES], READ, undefined, { kind: "unknown" }, title).map(({ kind }) => kind),
			[NOTES],
		);
	});

	it("rows 27, 28: a one-per-place kind is a plain row where none lives here, none where one does (not in makes)", () => {
		const [made] = offersFrom([RULES], READ, undefined, NONE, title);
		assert.deepEqual([made?.kind, made?.overriding, made?.overrides], [RULES, false, undefined]);
		assert.deepEqual(
			offersFrom([NOTES], READ, undefined, NONE, title).map(({ kind }) => kind),
			[NOTES],
		);
	});

	it("none above: plain Defaults, nothing to start from", () => {
		const [made] = offersFrom([DEFAULTS], READ, undefined, NONE, title);
		assert.equal(made?.overriding, false);
		assert.equal(made?.overrides, undefined);
	});
});
