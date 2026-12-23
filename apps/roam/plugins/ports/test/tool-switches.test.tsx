// The agents' port forward tools' switches (`tool-switches.tsx`) in a page, over port forwards in Team, Anna an Editor
// there: the Settings part words them as every agent tools kind's are (the note, one row per tool in a person's words, then
// Agents pick their own tools), each on unless switched off, and a flip switches its switch alone, `manage`'s too; a reader
// without Edit sees them with nothing to flip. The make form starts all on and hands over the switches as flipped.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PluginError } from "@earendil-works/pi-roam/v1";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { type MakeState, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { worldPage } from "../../../test/world-page.tsx";
import { messages, PortsKind, type PortsSwitch } from "../contract.ts";
import { PortsMake } from "../tool-switches.tsx";

/** A page with port forwards in Team switching off `off`, Anna there as `as` (a Viewer has no Edit). */
function open(off: PortsSwitch[], as: ComponentPageOptions["as"] = "editor") {
	return worldPage(
		{
			as,
			// The ports' page facet contributes tool cards to the transcript's registries, and the transcript's to the
			// preferences'; the switches' Manage row is the harness's.
			builtIns: ["things", "environments", "preferences", "transcript", "harness", "ports"],
		},
		async ({ thing }) => ({ ports: await thing(PortsKind, "Port forwards", undefined, { disabled: off }) }),
	);
}

/** The rows as shown: each switch's name, its words, whether it is on, whether it may be flipped. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-switch]")].map((each) => [
		each.dataset.switch,
		each.closest("label")?.textContent,
		each.hasAttribute("data-checked"),
	]);

/** What the Manage row says: the harness's words. */
const MANAGE_WORDS =
	"Agents pick their own toolsWhere a person made them Admin, agents can switch these tools on or off, including ones turned off here.";

describe("the port forward tools' switches in Settings", () => {
	it("word each tool as a person would, Manage last, and flip one switch at a time", async () => {
		const { page: p, ports } = await open(["close"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={p.team} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		// The machines' sections come above the switches.
		await p.loaded();
		assert.match(
			document.querySelector("[data-ports-tools]")?.textContent ?? "",
			/^Agent toolsAgents can manage forwards on the machine they work on\./,
		);
		assert.deepEqual(rows(), [
			["list", "List forwards", true],
			["open", "Open forwardsAgents can make a port public to anyone with the link.", true],
			["close", "Close forwards", false],
			["manage", MANAGE_WORDS, true],
		]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="open"]')!);
		await waitFor(() => assert.deepEqual(rows()[1]?.[2], false, "Open switched off"));
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.deepEqual(rows().at(-1)?.[2], false, "Manage switched off"));
		assert.deepEqual(
			p.calls.log.filter((call) => call.method === "switchTool").map(({ args }) => args[0]),
			[
				{ tool: "open", on: false },
				{ tool: "manage", on: false },
			],
		);
	});

	it("keep the saved choice during a refused write, then apply a retry", async () => {
		const { page: p, ports } = await open([]);
		const first = p.calls.hold(PortsKind, "switchTool");
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={p.team} />);
		const toggle = await p.screen.findByRole("switch", { name: "List forwards" });
		await p.loaded();
		await p.user.click(toggle);
		await waitFor(() => assert.ok(toggle.hasAttribute("data-disabled")));
		assert.equal(toggle.getAttribute("aria-checked"), "true");
		first.refuse(
			new PluginError("pi.ports.refused", "refused", { message: messages.message("notLetIn"), details: "" }),
		);
		await p.screen.findByRole("alert");
		assert.equal(toggle.getAttribute("aria-checked"), "true");
		await p.user.click(toggle);
		await waitFor(() => assert.equal(toggle.getAttribute("aria-checked"), "false"));
		assert.ok(p.screen.queryByRole("alert") === null);
	});

	it("show a reader without Edit the switches with nothing to flip", async () => {
		const { page: p, ports } = await open(["list"], "viewer");
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={p.team} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		await p.loaded();
		const { x, y, width, height } = document.querySelector('[data-switch="list"]')!.getBoundingClientRect();
		await p.user.mouse.move({ x: x + width / 2, y: y + height / 2 });
		await p.user.mouse.down();
		await p.user.mouse.up();
		await p.loaded();
		assert.deepEqual(rows()[0]?.[2], false, "still off");
		assert.deepEqual(
			p.calls.log.filter((call) => call.method === "switchTool"),
			[],
		);
	});
});

describe("the port forwards' make form", () => {
	it("starts Override here from the saved tools and changes only a checkbox draft", async () => {
		const { page: p, ports } = await open(["close"]);
		const states: MakeState<{ readonly disabled?: PortsSwitch[] }>[] = [];
		p.render(
			<PortsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				overrides={ports}
				workspace={p.team}
			/>,
		);
		const close = await p.screen.findByRole("checkbox", { name: "Close forwards" });
		assert.equal(close.getAttribute("aria-checked"), "false");
		assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: ["close"] } });
		await p.user.click(close);
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: [] } }));
		assert.equal(p.calls.log.filter((call) => call.method === "switchTool").length, 0);
	});

	it("starts with every switch on and hands over the switches as flipped", async () => {
		const { page: p } = await open([]);
		const states: MakeState<{ readonly disabled?: PortsSwitch[] }>[] = [];
		p.render(
			<PortsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={p.team}
			/>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: [] } });
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="list"]')!);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: ["list", "manage"] } }));
	});
});
