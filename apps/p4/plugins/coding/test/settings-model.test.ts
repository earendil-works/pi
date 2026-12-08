// The coding settings sheet's model (`settings-model.ts`) over its fixtures (`fixtures/settings.ts`): the sections a
// level shows (by its place: root, place, session; a section shown only at the root), their kinds (an override kind:
// the one in effect, here or from above, hidden here with Show, none with Make one here; a one-per-place kind: the
// stacked ones in path order, the one here last and removable; an interface's: its kinds' rows here, from above and
// hidden; a custom section), the claims (a kind, an interface's kinds; Other things here and From above get what no
// section shown claims, an override kind without a section too), read only without ticks and never hidden, the
// summaries, the sheet's entries and an unknown section read as the list; loading and denied.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SET, settingsFixtures } from "../fixtures/settings.ts";
import {
	FROM_ABOVE_SECTION,
	OTHER_SECTION,
	PEOPLE_SECTION,
	type SettingsModel,
	type SettingsSectionModel,
	settingsModelOf,
	YOU_SECTION,
} from "../settings-model.ts";

/** The model of a fixture. */
function modelOf(name: keyof typeof settingsFixtures): SettingsModel {
	return settingsModelOf(settingsFixtures[name]().inputs);
}

/** A section by id. */
function sectionOf(model: SettingsModel, id: string): SettingsSectionModel {
	return model.sections.find((section) => section.id === id)!;
}

/** The section's state, narrowed to its type. */
function as<T extends SettingsSectionModel["type"]>(
	section: SettingsSectionModel,
	type: T,
): Extract<SettingsSectionModel, { readonly type: T }> {
	assert.equal(section.type, type);
	return section as Extract<SettingsSectionModel, { readonly type: T }>;
}

describe("the settings sheet's sections by level", () => {
	it("the root shows every section naming it, a plugin's custom one included", () => {
		assert.deepEqual(
			modelOf("root").sections.map((section) => section.id),
			[
				"pi.sessions.defaults",
				"pi.tools.tools",
				"pi.providers.providers",
				"pi.environments.machines",
				"pi.prompt.instructions",
				"acme.ports.ports",
			],
		);
		assert.equal(as(sectionOf(modelOf("root"), "acme.ports.ports"), "custom").Section !== undefined, true);
	});

	it("a place leaves out the root's own; a session also the providers and machines", () => {
		assert.deepEqual(
			modelOf("place").sections.map((section) => section.id),
			[
				"pi.sessions.defaults",
				"pi.tools.tools",
				"pi.providers.providers",
				"pi.environments.machines",
				"pi.prompt.instructions",
			],
		);
		assert.deepEqual(
			modelOf("session").sections.map((section) => section.id),
			["pi.sessions.defaults", "pi.tools.tools", "pi.prompt.instructions"],
		);
	});

	it("lists the sheet's own entries after the registry's, grouped", () => {
		const model = modelOf("place");
		assert.deepEqual(model.entries.map((entry) => [entry.id, entry.group]).slice(-4), [
			[OTHER_SECTION, "place"],
			[FROM_ABOVE_SECTION, "place"],
			[PEOPLE_SECTION, "place"],
			[YOU_SECTION, "you"],
		]);
		assert.equal(model.known("pi.tools.tools"), true);
		assert.equal(model.known("acme.ports.ports"), false);
	});
});

describe("the settings sheet's override sections", () => {
	it("the one here in effect, Pi's above apart; no Change here (one lives here), a fixed one keeps it", () => {
		const defaults = as(sectionOf(modelOf("place"), "pi.sessions.defaults"), "override");
		assert.equal(defaults.state.inEffect?.thing, SET.defaults);
		assert.deepEqual([defaults.state.here, defaults.state.changeHere, defaults.state.useAbove], [true, false, false]);
		assert.deepEqual(defaults.summary, { kind: "from", from: null });
	});

	it("from above, read only here, with Change here starting from it", () => {
		const tools = as(sectionOf(modelOf("place"), "pi.tools.tools"), "override");
		assert.equal(tools.state.inEffect?.thing, SET.piTools);
		assert.deepEqual([tools.state.here, tools.state.changeHere, tools.state.overrides], [false, true, SET.piTools]);
		assert.deepEqual(tools.summary, { kind: "from", from: SET.pi });
	});

	it("one here not fixed: Use the one above again, and what applies after", () => {
		const tools = as(sectionOf(modelOf("toolsHere"), "pi.tools.tools"), "override");
		assert.deepEqual([tools.state.here, tools.state.useAbove, tools.state.after?.thing], [true, true, SET.piTools]);
	});

	it("a quiet place: none in effect, the hidden ones with Show, Make one here from the kind's defaults", () => {
		const defaults = as(sectionOf(modelOf("quiet"), "pi.sessions.defaults"), "override");
		assert.equal(defaults.state.inEffect, undefined);
		assert.deepEqual(
			defaults.state.hiddenAbove.map((row) => row.thing),
			[SET.piDefaults],
		);
		assert.deepEqual(
			[defaults.state.show, defaults.state.changeHere, defaults.state.overrides],
			[true, true, undefined],
		);
		assert.deepEqual(defaults.summary, { kind: "none" });
	});

	it("read only without ticks, never hidden: a Participant sees what applies", () => {
		const model = modelOf("participant");
		const tools = as(sectionOf(model, "pi.tools.tools"), "override");
		assert.equal(tools.state.inEffect?.thing, SET.piTools);
		assert.deepEqual([tools.state.changeHere, tools.state.useAbove, tools.state.show], [false, false, false]);
		assert.equal(model.sections.length, 5);
	});
});

describe("the settings sheet's one-per-place and additive sections", () => {
	it("one per place: the ones above in path order, the one here last, Remove with Move", () => {
		const rules = as(sectionOf(modelOf("place"), "pi.prompt.instructions"), "onePerPlace");
		assert.deepEqual(
			rules.state.above.map((row) => row.thing),
			[SET.piRules],
		);
		assert.deepEqual([rules.state.here?.thing, rules.state.remove, rules.state.add], [SET.rules, true, false]);
		assert.deepEqual(rules.summary, { kind: "count", count: 2 });
		const session = as(sectionOf(modelOf("session"), "pi.prompt.instructions"), "onePerPlace");
		assert.deepEqual(
			session.state.above.map((row) => row.thing),
			[SET.piRules, SET.rules],
		);
		assert.equal(session.state.add, true);
	});

	it("an interface claims every kind implementing it: here, above, hidden apart; Add by makes", () => {
		const providers = as(sectionOf(modelOf("place"), "pi.providers.providers"), "additive");
		assert.deepEqual(
			[providers.here, providers.above, providers.hidden].map((rows) => rows.map((row) => row.thing)),
			[[SET.openai], [SET.anthropic], [SET.oldLogin]],
		);
		assert.deepEqual(providers.can, { add: true, hide: true });
		assert.deepEqual(providers.summary, { kind: "count", count: 2 });
		assert.deepEqual(as(sectionOf(modelOf("participant"), "pi.providers.providers"), "additive").can, {
			add: false,
			hide: false,
		});
	});

	it("an empty interface section stays, with nothing in it", () => {
		const machines = as(sectionOf(modelOf("place"), "pi.environments.machines"), "additive");
		assert.deepEqual([machines.here, machines.above, machines.hidden], [[], [], []]);
	});
});

describe("the settings sheet's own parts", () => {
	it("Other things here: what lives here no section claims, by name; From above: the unclaimed from above", () => {
		const model = modelOf("place");
		assert.equal(model.other.kind, "ready");
		if (model.other.kind !== "ready" || model.fromAbove.kind !== "ready") return;
		assert.deepEqual(
			model.other.rows.map(({ row, ...offers }) => [row.thing, offers]),
			[[SET.plan, { part: true, rename: true, move: true, remove: true }]],
		);
		assert.equal(model.other.add, true);
		assert.deepEqual(
			model.fromAbove.rows.map(({ row, hide }) => [row.thing, hide]),
			[[SET.board, true]],
		);
		assert.equal(model.fromAbove.showsThings, true);
	});

	it("an override kind no section shown claims goes to Other things here and From above", () => {
		const fixture = settingsFixtures.place();
		const model = settingsModelOf({
			...fixture.inputs,
			sections: fixture.inputs.sections.filter((section) => section.id !== "pi.tools.tools"),
		});
		if (model.fromAbove.kind !== "ready") assert.fail("not ready");
		// A shown override thing: no Hide (Override here instead); another kind's has it.
		assert.deepEqual(
			model.fromAbove.rows.map(({ row, hide }) => [row.thing, hide]),
			[
				[SET.piTools, false],
				[SET.board, true],
			],
		);
	});

	it("Other things here offers a bare row Rename and Remove, a fixed one its part and Rename", () => {
		const fixture = settingsFixtures.place();
		const rows = fixture.inputs.rows.kind === "ready" ? fixture.inputs.rows.rows : [];
		const model = settingsModelOf({
			...fixture.inputs,
			rows: {
				kind: "ready",
				rows: rows.map((row) => (row.thing === SET.plan ? { ...row, letIn: false } : row)),
			},
		});
		if (model.other.kind !== "ready") assert.fail("not ready");
		assert.deepEqual(
			model.other.rows.map(({ row, ...offers }) => [row.thing, offers]),
			[[SET.plan, { part: false, rename: true, move: false, remove: true }]],
		);
		const fixed = settingsModelOf({
			...fixture.inputs,
			rows: { kind: "ready", rows: rows.map((row) => (row.thing === SET.plan ? { ...row, fixed: true } : row)) },
		});
		if (fixed.other.kind !== "ready") assert.fail("not ready");
		assert.deepEqual(
			fixed.other.rows.map(({ row, ...offers }) => [row.thing, offers]),
			[[SET.plan, { part: true, rename: true, move: false, remove: false }]],
		);
	});

	it("summaries: counts of the parts", () => {
		const model = modelOf("place");
		const summary = (id: string) => model.entries.find((entry) => entry.id === id)?.summary;
		assert.deepEqual(summary(OTHER_SECTION), { kind: "count", count: 1 });
		assert.deepEqual(summary(FROM_ABOVE_SECTION), { kind: "count", count: 1 });
		assert.deepEqual(summary(PEOPLE_SECTION), { kind: "nothing" });
	});
});

describe("the settings sheet's states", () => {
	it("loading: sections drawn loading, the parts loading, not ready", () => {
		const model = modelOf("loading");
		assert.equal(model.ready, false);
		assert.deepEqual(
			model.sections.map((section) => section.type),
			["loading", "loading", "loading", "loading", "loading"],
		);
		assert.equal(model.other.kind, "loading");
	});

	it("denied: says so", () => {
		assert.equal(modelOf("denied").denied, true);
	});

	it("an unknown section in the address reads as the list", () => {
		assert.equal(modelOf("unknownSection").shown, undefined);
	});

	it("opens and closes through its calls", () => {
		const fixture = settingsFixtures.place();
		const model = settingsModelOf(fixture.inputs);
		model.open("pi.tools.tools", "push");
		model.close();
		assert.deepEqual(fixture.calls, [
			{ act: "open", args: ["pi.tools.tools", "push"] },
			{ act: "close", args: [] },
		]);
	});
});
