// A locked kind's rung table (`locked-table.ts`, target §8 "Locked kinds"): the ticks a lock withholds leave every
// rung's, every plugin role's and every rung's here set, for people and agents; the others stay; nothing withheld answers the table
// itself; one locked table per table, collected with it (testing.md rule 8). A kind's `withholds` (declaration policy,
// `checkWithholds`): each a tick of it giving no state directly, none given by a tick kept, and no tick given only by a
// withheld one; every built-in switch kind's `["edit"]` passes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, bool, editor, method, obj, plugin, RUNGS, type Rung, viewer } from "@earendil-works/pi-roam/v1";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { recordedTicksOf } from "../../src/things/kind-forms.ts";
import { checkWithholds, lockedTable } from "../../src/things/locked-table.ts";
import { type RungTable, rungTableOf, ticksAt } from "../../src/things/rung-table.ts";
import { collected } from "../until.ts";

const forums = plugin("acme.forums");
const label = (key: string) => ({ namespace: "acme.forums", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });

/** A switch thing: reading it at Viewer, editing it at Editor or as a Moderator. */
const Switch = forums.thing("switch", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		edit: { label: label("edit"), atLeast: [editor, Moderator], gives: ["read"] },
		reset: { label: label("reset"), atLeast: admin, gives: ["read"] },
	},
});

/** What each rung has for `audience`, Viewer to Admin, with plugin roles `extras`. */
function rows(table: RungTable, audience: "people" | "agents", extras?: readonly string[]): string[][] {
	return RUNGS.map((rung: Rung) => [...ticksAt(table, rung, audience, extras)].sort());
}

describe("a locked rung table", () => {
	it("takes the withheld ticks out of every rung and plugin role, for people and agents", () => {
		const locked = lockedTable(Switch.info.table, ["edit"]);
		for (const audience of ["people", "agents"] as const) {
			assert.deepEqual(rows(locked, audience), [["read"], ["read"], ["read"], ["read", "reset"]]);
			assert.deepEqual(rows(locked, audience, ["acme.forums.moderator"]), [
				["read"],
				["read"],
				["read"],
				["read", "reset"],
			]);
		}
		assert.deepEqual(rows(Switch.info.table, "people"), [
			["read"],
			["read"],
			["edit", "read"],
			["edit", "read", "reset"],
		]);
	});

	it("takes them out of the here ticks too: a here tick withheld is read nowhere", () => {
		const Lathe = forums.thing("lathe", {
			version: 1,
			ticks: {
				watch: { label: label("watch"), atLeast: viewer },
				operate: { label: label("operate"), atLeast: editor, here: true },
				oil: { label: label("oil"), atLeast: viewer, here: true },
			},
		});
		const locked = lockedTable(Lathe.info.table, ["operate"]);
		assert.deepEqual([...Lathe.info.table.here.people.editor].sort(), ["oil", "operate"]);
		assert.deepEqual([...locked.here.people.editor], ["oil"]);
		checkWithholds(Lathe.info, ["operate"]);
	});

	it("is the table itself when nothing is withheld, and one table per table", () => {
		const { table } = Switch.info;
		assert.equal(lockedTable(table, []), table);
		assert.equal(lockedTable(table, ["edit"]), lockedTable(table, ["edit"]));
	});

	it("follows a changed withheld list over the same table (a server facet reloaded beside its contract)", () => {
		const { table } = Switch.info;
		const edit = lockedTable(table, ["edit"]);
		const reset = lockedTable(table, ["reset"]);
		assert.notEqual(reset, edit);
		assert.deepEqual(rows(reset, "people"), [["read"], ["read"], ["edit", "read"], ["edit", "read"]]);
		assert.equal(lockedTable(table, ["reset"]), reset);
	});

	it("goes with its table", async () => {
		const refs = (() => {
			const table = rungTableOf(recordedTicksOf(Switch.info).ticks, Switch.name);
			const locked = lockedTable(table, ["edit"]);
			return [new WeakRef(table), new WeakRef(locked)];
		})();
		assert.ok(await collected(refs));
	});
});

/** A switch kind's members: its state and a setter (each case's ticks give them). */
const SWITCH = { version: 1, state: { on: bool() }, methods: { set: method(obj({ on: bool() })) } } as const;

describe("a kind's withheld ticks", () => {
	it("pass when each is a tick giving no state, given by none kept, and taking out only itself", () => {
		const kind = forums.thing("ok", {
			...SWITCH,
			ticks: {
				read: { label: label("read"), gives: ["on"], atLeast: viewer },
				edit: { label: label("edit"), gives: ["read", "set"], atLeast: editor },
			},
		});
		checkWithholds(kind.info, ["edit"]);
		checkWithholds(CodingToolsKind.info, ["edit"]);
	});

	it("throw for a name that is no tick, a tick giving state, and one a kept tick gives", () => {
		const kind = forums.thing("bad", {
			...SWITCH,
			ticks: {
				read: { label: label("read"), gives: ["on"], atLeast: viewer },
				edit: { label: label("edit"), gives: ["read", "set"], atLeast: editor },
				manage: { label: label("manage"), gives: ["edit"], atLeast: admin },
			},
		});
		assert.throws(() => checkWithholds(kind.info, ["rename"]), /no tick of the kind/);
		assert.throws(() => checkWithholds(kind.info, ["read"]), /gives state "on" directly/);
		assert.throws(() => checkWithholds(kind.info, ["edit"]), /tick "manage" gives "edit"/);
	});

	it("throw when a here tick withheld alone gives one among the here ticks", () => {
		// Through a place, Watch is read by the role there only through Operate: withholding Operate would leave it.
		const kind = forums.thing("press", {
			version: 1,
			ticks: {
				watch: { label: label("watch"), atLeast: viewer },
				operate: { label: label("operate"), atLeast: editor, here: true, gives: ["watch"] },
			},
		});
		assert.throws(() => checkWithholds(kind.info, ["operate"]), /only a withheld one gives/);
	});

	it("throw when a tick is given only by a withheld one where it is", () => {
		// Moderators get Read only through Edit: withholding Edit would leave them Read with nothing giving it.
		const kind = forums.thing("only", {
			...SWITCH,
			ticks: {
				read: { label: label("read"), gives: ["on"], atLeast: viewer },
				edit: { label: label("edit"), gives: ["read", "set"], atLeast: [editor, Moderator] },
			},
		});
		assert.throws(() => checkWithholds(kind.info, ["edit"]), /only a withheld one gives/);
	});
});
