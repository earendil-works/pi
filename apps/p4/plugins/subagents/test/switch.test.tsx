// The subagent tools' page side (`switch.tsx`) on page stand-ins, Pi's subagent tools (off where a case says) and Team
// below it. The Settings part: an Editor of Pi switches subagents off, the switch then showing what the thing answers;
// shown read-only (from above) or without Edit (a lock from the files withholds it) nobody can switch it. The make form
// in the add sheet at Team: Override here starts from the thing it overrides, and Make hands over what the switch
// shows; on when the thing it overrides can't be read from the start.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE, Place, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { AddThing, ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { SubagentToolsKind } from "../contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const tools = ids.thing("subagents", SubagentToolsKind);

/** What a make answers: the thing made. */
const MADE = ids.thing("made", SubagentToolsKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * A page at `viewport` with Pi's subagent tools switched as `enabled` says, Anna's ticks on them `ticks` (none: she
 * can't read them), Team below Pi where she may make the kind; a make answers the thing made.
 */
async function open(viewport: Viewport, enabled: boolean, ticks: readonly string[]): Promise<PageStandIns> {
	const value = standInValue<boolean>(enabled);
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
				standIn(SubagentToolsKind, ({ self }) => ({
					enabled: () => value.watch(self),
					set: async ({ enabled: to }) => {
						value.set(to);
						return null;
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
	await p.user.click(document.querySelector<HTMLElement>("[data-things-make-go]")!);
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
	}

	it("shown read-only, an Editor sees the switch and can't switch it", async () => {
		const p = await open(DESKTOP, false, ["read", "edit"]);
		p.render(<Part readOnly />);
		await switchShows(false, false);
		assert.deepEqual(p.errors, []);
	});

	it("without Edit (a lock withholds it), the switch is read only", async () => {
		const p = await open(DESKTOP, false, ["read"]);
		p.render(<Part readOnly={false} />);
		await switchShows(false, false);
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts from the subagent tools it overrides, and hands its own switch on", async () => {
		const p = await open(DESKTOP, false, ["read"]);
		p.render(<Override />);
		await switchShows(false, true);
		await p.user.click(document.querySelector<HTMLElement>("[data-subagents-switch]")!);
		await switchShows(true, true);
		assert.deepEqual(await make(p), { enabled: true }, "made switched on");
		assert.deepEqual(p.errors, []);
	});

	it("the make form starts on when the thing it overrides can't be read from the start", async () => {
		const p = await open(DESKTOP, false, []);
		p.render(<Override />);
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-subagents-override-source="unavailable"]') !== null,
				"its source refused",
			),
		);
		await switchShows(true, true);
		assert.deepEqual(await make(p), { enabled: true }, "made switched on");
		assert.deepEqual(p.errors, []);
	});
});
