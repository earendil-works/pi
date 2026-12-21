// The subagent tools' page side (`switch.tsx`) on page stand-ins, Pi's subagent tools (off where a case says) and Team
// below it. The Settings part: an Editor of Pi switches subagents off, the switch then showing what the thing answers,
// and Agents pick their own tools (`manage`) off and on, each flip its switch alone; shown read-only (from above) or
// without Edit (a lock from the files withholds it) nobody can switch them. The make form in the add sheet at Team:
// Override here starts from the thing it overrides, and Make hands over what the switches show; all on when the thing
// it overrides can't be read from the start.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { piKeysStandIn } from "../../../test/pi-keys-stand-in.ts";
import { SubagentToolsKind } from "../contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const tools = ids.thing("subagents", SubagentToolsKind);

/** What a make answers: the thing made. */
const MADE = ids.thing("made", SubagentToolsKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * A page at `viewport` with Pi's subagent tools switched as `enabled` says (`manage` as `manage` says, on when left
 * out), Anna's ticks on them `ticks` (none: she can't read them), Team below Pi where she may make the kind; a make
 * answers the thing made.
 */
async function open(
	viewport: Viewport,
	enabled: boolean,
	ticks: readonly string[],
	manage = true,
	beforeManage?: () => Promise<void>,
): Promise<PageStandIns> {
	const value = standInValue<boolean>(enabled);
	const off = standInValue<"manage"[]>(manage ? [] : ["manage"]);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			// The subagents plugin's page facet contributes to the transcript's and the commands' registries too.
			builtIns: ["things", "preferences", "transcript", "commands", "subagents"],
			viewport,
			kinds: [SubagentToolsKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: tools, kind: SubagentToolsKind.name, name: "Subagents", ticks }],
				children: [{ workspace: team, kind: Place.name, name: "Team", makes: [SubagentToolsKind.name] }],
			},
			serve: [
				piKeysStandIn(),
				standIn(SubagentToolsKind, ({ self }) => ({
					enabled: () => value.watch(self),
					disabled: () => off.watch(self),
					set: async ({ enabled: to }) => {
						value.set(to);
						return null;
					},
					switchTool: async ({ on }) => {
						await beforeManage?.();
						const now: "manage"[] = on ? [] : ["manage"];
						off.set(now);
						return now;
					},
				})),
			],
			answers: (call) => (call.method === "makeThing" ? { kind: "thing", thing: MADE } : undefined),
		},
		context,
	);
	return page;
}

/** Pi's subagent tools' Settings part as the things layer's host draws it at Pi (`readOnly`: shown from above). */
function Part({ readOnly }: { readonly readOnly: boolean }) {
	return <ThingPart part="Settings" readOnly={readOnly} thing={tools} workspace={pi} />;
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
const calls = (p: PageStandIns, method: string) =>
	p.log.calls.filter((call) => call.method === method).map((call) => call.args);

/** The add sheet at Team on Override here of Pi's subagent tools. */
function Override() {
	return (
		<AddThing
			onAdded={() => {}}
			onClose={() => {}}
			start={{ kind: SubagentToolsKind.name, overrides: tools }}
			workspace={team}
		/>
	);
}

/** Makes from the open make form, once its Make is drawn: the `makeThing` call's input. */
async function make(p: PageStandIns): Promise<unknown> {
	await waitFor(() => assert.ok(document.querySelector("[data-things-make-go]") !== null, "Make"));
	p.frames.gate("");
	try {
		await p.user.click(await p.screen.findByRole("button", { name: "Make" }));
		await waitFor(() => assert.ok(p.frames.held().length > 0));
		const choices = p.screen.getAllByRole("checkbox");
		assert.ok(
			choices.every((box) => box.hasAttribute("data-disabled")),
			"the submitted choices stay fixed",
		);
	} finally {
		p.frames.release();
	}
	await waitFor(() => assert.equal(calls(p, "makeThing").length, 1, "made"));
	return (calls(p, "makeThing")[0] as { readonly input: unknown }).input;
}

describe("the subagent tools' page side on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`an Editor of Pi switches subagents off, the switch showing what the thing answers (${look})`, async () => {
			const p = await open(viewport, true, ["read", "edit"]);
			p.render(<Part readOnly={false} />);
			await switchShows(true, true);
			await p.user.click(document.querySelector<HTMLElement>("[data-subagents-switch]")!);
			await waitFor(() => assert.deepEqual(calls(p, "set"), [{ enabled: false }], "the flip sent"));
			await switchShows(false, true);
			assert.deepEqual(p.errors, []);
		});

		it(`an Editor of Pi switches Agents pick their own tools off and on, the subagent switch left alone (${look})`, async () => {
			const p = await open(viewport, true, ["read", "edit"]);
			p.render(<Part readOnly={false} />);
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
			assert.deepEqual(p.errors, []);
		});
	}

	it("keeps the management switch available while a change to subagents is pending", async () => {
		const p = await open(DESKTOP, true, ["read", "edit"]);
		p.render(<Part readOnly={false} />);
		const start = await p.screen.findByRole("switch", { name: "Start and message subagents" });
		p.frames.gate("");
		try {
			await p.user.click(start);
			await switchShows(true, false);
			assert.deepEqual(manageShown(), [true, false]);
			assert.ok(start.matches(":disabled, [aria-disabled=true]"));
			assert.equal(start.getAttribute("aria-checked"), "true");
			await p.user.click(p.screen.getByRole("switch", { name: /Agents pick/ }));
		} finally {
			p.frames.release();
		}
		await switchShows(false, true);
		await manageShows(false, true);
		assert.deepEqual(p.errors, []);
	});

	it("shown read-only, an Editor sees the switches and can't switch them", async () => {
		const p = await open(DESKTOP, false, ["read", "edit"], false);
		p.render(<Part readOnly />);
		await switchShows(false, false);
		await manageShows(false, false);
		assert.deepEqual(p.errors, []);
	});

	it("without Edit (a lock withholds it), the switches are read only", async () => {
		const p = await open(DESKTOP, false, ["read"]);
		p.render(<Part readOnly={false} />);
		await switchShows(false, false);
		await manageShows(true, false);
		assert.deepEqual(p.errors, []);
	});

	it("shows a refused management change under its switch and clears it on retry", async () => {
		const first = Promise.withResolvers<void>();
		let attempts = 0;
		const p = await open(DESKTOP, true, ["read", "edit"], true, async () => {
			if (++attempts === 1) await first.promise;
		});
		p.render(<Part readOnly={false} />);
		const manage = await p.screen.findByRole("switch", { name: /Agents pick/ });
		await p.user.click(manage);
		try {
			await waitFor(() => assert.ok(manage.matches(":disabled, [aria-disabled=true]")));
			assert.equal(document.querySelectorAll("[role=switch][data-disabled]").length, 1);
			assert.equal(manage.getAttribute("aria-checked"), "true");
		} finally {
			first.reject(new Error("Refused"));
		}
		await waitFor(() => assert.ok(manage.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(manage.hasAttribute("data-checked"));
		assert.equal(manage.matches(":disabled, [aria-disabled=true]"), false);
		assert.ok(p.screen.getByRole("alert").closest("li") === manage.closest("li")?.nextElementSibling);
		await p.user.click(manage);
		await waitFor(() => assert.ok(manage.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts from the subagent tools it overrides, and hands its own switches on", async () => {
		const p = await open(DESKTOP, false, ["read"], false);
		p.render(<Override />);
		await switchShows(false, true);
		await manageShows(false, true);
		await p.user.click(document.querySelector<HTMLElement>("[data-subagents-switch]")!);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await switchShows(true, true);
		await manageShows(true, true);
		assert.deepEqual(await make(p), { enabled: true, disabled: [] }, "made switched on");
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts all on when the thing it overrides can't be read from the start", async () => {
		const p = await open(DESKTOP, false, []);
		p.render(<Override />);
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-subagents-override-source="unavailable"]') !== null,
				"its source refused",
			),
		);
		await switchShows(true, true);
		await manageShows(true, true);
		assert.deepEqual(await make(p), { enabled: true, disabled: [] }, "made switched on");
		assert.deepEqual(p.errors, []);
	});
});
