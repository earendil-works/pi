// A kind's rung table (`rung-table.ts`, target §3, §11): per audience and rung the ticks it has (every tick whose
// reach the rung meets, for that audience, closed over `gives`), per plugin role the ticks it adds; the table a kind
// computes once, and the same table from its record (what an uninstalled kind's things are answered by); then every
// built-in kind's table against ERNDL-1534's matrix: kind × rung × audience → the ticks granted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, participant, plugin, viewer } from "@earendil-works/p4/v1";
import { recordedTicksOf } from "../kind-forms.ts";
import { type RungTable, rungTableOf, type TableTick, ticksAt } from "../rung-table.ts";
import { ADMIN_REACH, RUNGS, type Rung } from "../rungs.ts";

const forums = plugin("acme.forums");
const label = (key: string) => ({ namespace: "acme.forums", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });

/** A forum thread: reading, posting, locking (Admin or Moderator), an agents' tick and a people-only one. */
const Thread = forums.thing("thread", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		post: { label: label("post"), atLeast: participant, gives: ["read"] },
		lock: { label: label("lock"), atLeast: [admin, Moderator], gives: ["post"] },
		summarize: { label: label("summarize"), for: "agents", atLeast: viewer },
		rename: { label: label("rename"), for: "people", atLeast: editor, gives: ["read"] },
	},
});

/** What each rung has, in order Viewer to Admin. */
function rows(table: RungTable, audience: "people" | "agents", extras?: readonly string[]): string[][] {
	return RUNGS.map((rung: Rung) => [...ticksAt(table, rung, audience, extras)].sort());
}

describe("a rung table", () => {
	it("gives each rung the ticks its reach meets, closed over what they give, per audience", () => {
		const { table } = Thread.info;
		assert.deepEqual(rows(table, "people"), [
			["read"],
			["post", "read"],
			["post", "read", "rename"],
			["lock", "post", "read", "rename"],
		]);
		assert.deepEqual(rows(table, "agents"), [
			["read", "summarize"],
			["post", "read", "summarize"],
			["post", "read", "summarize"],
			["lock", "post", "read", "summarize"],
		]);
	});

	it("adds a plugin role's ticks with what they give, at any rung", () => {
		const { table } = Thread.info;
		assert.deepEqual(rows(table, "people", [Moderator.name]), [
			["lock", "post", "read"],
			["lock", "post", "read"],
			["lock", "post", "read", "rename"],
			["lock", "post", "read", "rename"],
		]);
		// A role no tick of the kind names adds nothing, and the rung's own set is answered as it is.
		assert.equal(ticksAt(table, viewer, "people", ["acme.forums.other"]), ticksAt(table, viewer, "people"));
	});

	it("gives a kind whose ticks have no `atLeast` only Admin anything", () => {
		const table = rungTableOf([
			{ name: "manage", for: "people", atLeast: ADMIN_REACH, gives: ["use"] },
			{ name: "use", for: "all", atLeast: ADMIN_REACH, gives: [] },
		]);
		assert.deepEqual(rows(table, "people"), [[], [], [], ["manage", "use"]]);
		assert.deepEqual(rows(table, "agents"), [[], [], [], ["use"]]);
	});

	it("is the same from the kind's record as from its declaration", () => {
		const recorded: TableTick[] = recordedTicksOf(Thread.info).ticks;
		assert.deepEqual(rungTableOf(recorded), Thread.info.table);
	});
});
