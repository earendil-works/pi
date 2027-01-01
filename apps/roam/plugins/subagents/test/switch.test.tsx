// The subagent tools' page side (`switch.tsx`) in Chromium, Pi's subagent tools (off where a case says) and Team
// below it. The Settings part: an Editor of Pi switches subagents off, the switch then showing what the thing
// answers, and Agents in here can change this (`manage`) off and on, each flip its switch alone; shown read-only (from
// above) or without Edit (a lock from the files withholds it) nobody can switch them. The make form in the add sheet
// at Team: Override here starts from the thing it overrides, and Make hands over what the switches show; all on when
// the thing it overrides can't be read from the start.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, Workspace } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { SubagentToolsKind } from "../contract.ts";

/** An Editor of Team with `role` at Pi (`none`: can't read Pi's tools); the owner switches off `off`. */
async function open(viewport: Viewport, role: "editor" | "viewer" | "none", off: readonly ("start" | "manage")[] = []) {
	const { page, tools } = await worldPage(
		{ as: "editor", builtIns: ["things", "preferences", "transcript", "commands", "harness", "subagents"], viewport },
		async ({ pi, things, role: assign }) => {
			const tools = (await things.placesIn(pi))
				.map((place) => idOf(SubagentToolsKind, place))
				.find((id) => id !== undefined)!;
			const at = { workspace: pi, thing: tools };
			if (off.includes("start")) await ownerCalls(SubagentToolsKind.name, at, "set", { enabled: false });
			if (off.includes("manage"))
				await ownerCalls(SubagentToolsKind.name, at, "switchTool", { tool: "manage", on: false });
			await assign(pi, role === "none" ? "viewer" : role);
			if (role === "none") await assign(pi, "none", { thing: tools });
			return { tools };
		},
	);
	return { p: page, tools };
}

/** The switch as shown: whether it is on, whether it is disabled (read only); `undefined` while not drawn. */
function shown(): readonly [boolean, boolean] | undefined {
	const row = document.querySelector<HTMLElement>("[data-subagents-switch]");
	return row === null ? undefined : [row.hasAttribute("data-checked"), row.hasAttribute("data-disabled")];
}

/** Waits until the switch shows on as `on` says, switchable or read only as `editable` says. */
const switchShows = (on: boolean, editable: boolean) =>
	waitFor(() =>
		assert.deepEqual(shown(), [on, !editable], `${on ? "on" : "off"}, ${editable ? "switchable" : "read only"}`),
	);

/** The `manage` row as shown: whether it is on, whether it is disabled (read only); `undefined` while not drawn. */
function manageShown(): readonly [boolean, boolean] | undefined {
	const row = document.querySelector<HTMLElement>('[data-switch="manage"]');
	return row === null ? undefined : [row.hasAttribute("data-checked"), row.hasAttribute("data-disabled")];
}

/** Waits until the `manage` row shows on as `on` says, switchable or read only as `editable` says. */
const manageShows = (on: boolean, editable: boolean) =>
	waitFor(() =>
		assert.deepEqual(
			manageShown(),
			[on, !editable],
			`manage ${on ? "on" : "off"}, ${editable ? "switchable" : "read only"}`,
		),
	);

/** The calls of `method` made, each its arguments. */
const calls = (p: ComponentPage, method: string) =>
	p.calls.log.filter((call) => call.method === method).map((call) => call.args[0]);

/** Makes from the open make form, once its Make is drawn: the `makeThing` call's input. */
async function make(p: ComponentPage): Promise<unknown> {
	await waitFor(() => assert.ok(document.querySelector("[data-things-make-go]") !== null, "Make"));
	const pending = p.calls.hold(Workspace, "makeThing");
	try {
		await p.user.click(await p.screen.findByRole("button", { name: "Make" }));
		await pending.made;
		const choices = p.screen.getAllByRole("checkbox");
		assert.ok(
			choices.every((box) => box.hasAttribute("data-disabled")),
			"the submitted choices stay fixed",
		);
	} finally {
		pending.release();
	}
	await p.loaded();
	assert.equal(calls(p, "makeThing").length, 1, "made");
	return (calls(p, "makeThing")[0] as { readonly input: unknown }).input;
}

describe("the subagent tools' page side", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`an Editor of Pi switches subagents off, the switch showing what the thing answers (${look})`, async () => {
			const { p, tools } = await open(viewport, "editor");
			p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly={false} />);
			await switchShows(true, true);
			await p.user.click(document.querySelector<HTMLElement>("[data-subagents-switch]")!);
			await waitFor(() => assert.deepEqual(calls(p, "set"), [{ enabled: false }], "the flip sent"));
			await switchShows(false, true);
		});

		it(`an Editor of Pi switches Agents in here can change this off and on, the subagent switch left alone (${look})`, async () => {
			const { p, tools } = await open(viewport, "editor");
			p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly={false} />);
			await manageShows(true, true);
			await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
			await manageShows(false, true);
			await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
			await manageShows(true, true);
			assert.deepEqual(calls(p, "switchTool"), [
				{ tool: "manage", on: false },
				{ tool: "manage", on: true },
			]);
			assert.deepEqual(calls(p, "set"), [], "the subagent switch untouched");
			await switchShows(true, true);
		});
	}

	it("keeps the management switch available while a change to subagents is pending", async () => {
		const { p, tools } = await open(DESKTOP, "editor");
		p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly={false} />);
		const start = await p.screen.findByRole("switch", { name: "Start and message subagents" });
		const startFlip = p.calls.hold(SubagentToolsKind, "set");
		const manageFlip = p.calls.hold(SubagentToolsKind, "switchTool");
		try {
			await p.user.click(start);
			await startFlip.made;
			await switchShows(true, false);
			assert.deepEqual(manageShown(), [true, false]);
			assert.ok(start.matches(":disabled, [aria-disabled=true]"));
			assert.equal(start.getAttribute("aria-checked"), "true");
			await p.user.click(p.screen.getByRole("switch", { name: /Agents in here/ }));
			await manageFlip.made;
		} finally {
			startFlip.release();
			manageFlip.release();
		}
		await switchShows(false, true);
		await manageShows(false, true);
	});

	it("shown read-only, an Editor sees the switches and can't switch them", async () => {
		const { p, tools } = await open(DESKTOP, "editor", ["start", "manage"]);
		p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly />);
		await switchShows(false, false);
		await manageShows(false, false);
	});

	it("without Edit (a lock withholds it), the switches are read only", async () => {
		const { p, tools } = await open(DESKTOP, "editor");
		p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly={false} />);
		await switchShows(true, true);
		await devicePolicy("pi.json", { kinds: { [SubagentToolsKind.name]: { value: { enabled: false }, lock: true } } });
		await switchShows(false, false);
		await manageShows(true, false);
	});

	it("shows a refused management change under its switch and clears it on retry", async () => {
		const { p, tools } = await open(DESKTOP, "editor");
		const first = p.calls.hold(SubagentToolsKind, "switchTool");
		p.render(<ThingPart part="Settings" thing={tools} workspace={p.pi} readOnly={false} />);
		const manage = await p.screen.findByRole("switch", { name: /Agents in here/ });
		await p.user.click(manage);
		try {
			await first.made;
			await waitFor(() => assert.ok(manage.matches(":disabled, [aria-disabled=true]")));
			assert.equal(document.querySelectorAll("[role=switch][data-disabled]").length, 1);
			assert.equal(manage.getAttribute("aria-checked"), "true");
		} finally {
			first.refuse(new Error("Refused"));
		}
		await waitFor(() => assert.ok(manage.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(manage.hasAttribute("data-checked"));
		assert.equal(manage.matches(":disabled, [aria-disabled=true]"), false);
		assert.ok(p.screen.getByRole("alert").closest("li") === manage.closest("li")?.nextElementSibling);
		await p.user.click(manage);
		await waitFor(() => assert.ok(manage.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
	});

	it("the make form starts from the subagent tools it overrides, and hands its own switches on", async () => {
		const { p, tools } = await open(DESKTOP, "viewer", ["start", "manage"]);
		p.render(
			<AddThing
				onAdded={() => {}}
				onClose={() => {}}
				start={{ kind: SubagentToolsKind.name, overrides: tools }}
				workspace={p.team}
			/>,
		);
		await switchShows(false, true);
		await manageShows(false, true);
		await p.user.click(document.querySelector<HTMLElement>("[data-subagents-switch]")!);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await switchShows(true, true);
		await manageShows(true, true);
		assert.deepEqual(await make(p), { enabled: true, disabled: [] }, "made switched on");
	});

	it("the make form starts all on when the thing it overrides can't be read from the start", async () => {
		const { p, tools } = await open(DESKTOP, "none", ["start"]);
		p.render(
			<AddThing
				onAdded={() => {}}
				onClose={() => {}}
				start={{ kind: SubagentToolsKind.name, overrides: tools }}
				workspace={p.team}
			/>,
		);
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-subagents-override-source="unavailable"]') !== null,
				"its source refused",
			),
		);
		await switchShows(true, true);
		await manageShows(true, true);
		assert.deepEqual(await make(p), { enabled: true, disabled: [] }, "made switched on");
	});
});
