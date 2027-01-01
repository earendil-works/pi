// The machine rule (`machine-rules.ts`, target §14): Use is asked of a person, Work of an agent, nothing of the server; a
// person let in only by a kind's own tick (an SSH host's Edit) may not use the machine, nor an agent let in otherwise;
// the server always may; a refusal says why in the message the person or agent reads. What a caller may do there:
// hands-on with Use (a person) or Work (an agent), watching with Read, else nothing. An answer in what a place gives
// counts only for a machine, by its own key. That it is asked anew at each call, through an update and without its
// plugin: `rules-asked.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Caller, Ctx } from "@earendil-works/pi-roam/v1";
import { ids, refused } from "@earendil-works/pi-roam/v1/testing";
import { Machine, ThisDevice } from "../contract.ts";
import { MACHINE_RULES } from "../machine-rules.ts";

const LEO: Caller = { kind: "person", person: ids.person("leo") };
const AGENT: Caller = { kind: "agent", session: ids.session("s1") };
const SERVER: Caller = { kind: "server" };

/** A machine's id, and the place it is asked at. */
const M1 = ids.thing("m1");
const TEAM = ids.workspace("team");

/** What a place gives a caller, each thing with its ticks; the machine is `M1`. */
type Given = Parameters<typeof MACHINE_RULES.decideIn>[0]["given"];

/** A place giving `ticks` on the machine (none: nothing of it). */
const giving = (ticks: readonly string[]) =>
	// Only what the rule reads of an answer.
	(ticks.length === 0 ? {} : { [M1]: { kind: ThisDevice.name, implements: Machine.name, ticks } }) as unknown as Given;

/** What `caller` with `ticks` there may do on the machine: by the live rule, and by the one asked at a call. */
const may = async (caller: Caller, ...ticks: readonly string[]) => {
	const live = MACHINE_RULES.decideIn({ given: giving(ticks), machine: M1, caller });
	const asked = await MACHINE_RULES.decide({ workspace: TEAM, machine: M1, caller }, answering(ticks));
	assert.deepEqual(asked, live, "one rule");
	return live.kind;
};

/** A call's context whose things layer answers `ticks` on the machine. */
function answering(ticks: readonly string[]): Ctx {
	const answerOf = async ({ thing }: { readonly thing: string }) => giving(ticks)[thing] ?? null;
	// The one call the rule makes.
	return { get: async () => ({ answerOf }) } as unknown as Ctx;
}

describe("what a caller may do on a machine", () => {
	it("a person: hands-on with Use, watching with Read alone, nothing with a kind's own tick alone or no answer", async () => {
		assert.deepEqual(await Promise.all([may(LEO, "read", "use"), may(LEO, "edit", "use"), may(LEO, "read")]), [
			"use",
			"use",
			"read",
		]);
		assert.deepEqual(await Promise.all([may(LEO, "edit"), may(LEO, "work"), may(LEO)]), ["none", "none", "none"]);
	});

	it("an agent: hands-on with Work, else nothing (Read and Use are people's)", async () => {
		assert.deepEqual(await Promise.all([may(AGENT, "work"), may(AGENT, "read", "use"), may(AGENT)]), [
			"use",
			"none",
			"none",
		]);
	});

	it("the server: hands-on, whatever the answer", async () => {
		assert.equal(await may(SERVER), "use");
	});
});

describe("refusing a machine", () => {
	it("passes a caller who may, and refuses with why: not here, no Use, no Work", async () => {
		const check = (caller: Caller, ...ticks: readonly string[]) =>
			MACHINE_RULES.check({ workspace: TEAM, machine: M1, caller }, answering(ticks));
		await check(LEO, "use");
		await check(SERVER);
		await refused(check(LEO), "forbidden", "notHere");
		await refused(check(LEO, "edit"), "forbidden", "noUse");
		await refused(check(LEO, "read"), "forbidden", "noUse");
		await refused(check(AGENT, "use"), "forbidden", "noWork");
		await refused(check(AGENT), "forbidden", "notHere");
	});
});

describe("what must still hold at a make's commit", () => {
	it("is Use of a person, Work of an agent, nothing of the server", () => {
		const ticks = [LEO, AGENT, SERVER].map((caller) =>
			MACHINE_RULES.requirements({ workspace: TEAM, machine: M1, caller }).map((each) =>
				each.kind === "answer" ? [each.workspace, each.thing, each.caller, each.tick] : each.kind,
			),
		);
		assert.deepEqual(ticks, [[[TEAM, M1, LEO, "use"]], [[TEAM, M1, AGENT, "work"]], []]);
	});
});

describe("what a place gives", () => {
	it("counts only for a machine, by its own key: nothing for another thing or an inherited name", () => {
		const note = { kind: "notes", implements: "", ticks: ["use"] };
		// Only what the rule reads of an answer.
		const given = { ...giving(["use"]), notes: note } as unknown as Given;
		const kindOf = (machine: string) => MACHINE_RULES.decideIn({ given, machine, caller: LEO }).kind;
		assert.deepEqual([kindOf(M1), kindOf("notes"), kindOf("toString")], ["use", "none", "none"]);
	});
});
