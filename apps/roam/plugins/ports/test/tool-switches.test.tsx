// The agents' port forward tools' switches (`web.tsx`, the harness's `switchesPage`) in a page, over port forwards in Team, Anna an Editor
// there: the Settings part words them as every agent tools kind's are (the note, one row per tool in a person's words, then
// Agents in here can change this), each on unless switched off, and a flip switches its switch alone, `manage`'s too; a reader
// without Edit sees them with nothing to flip. The forwards aren't there: they are in their machine's Settings
// (`machine-forwards-part.test.tsx`). The make form: `test/agent-tool-pages.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PluginError } from "@earendil-works/pi-roam/v1";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import { messages, PortsKind, type PortsSwitch } from "../contract.ts";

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
const MANAGE_WORDS = "Agents in here can change thisGives agents in here the tools for it. They still need Admin here.";

describe("the port forward tools' switches in Settings", () => {
	it("word each tool as a person would, Manage last, and flip one switch at a time", async () => {
		const { page: p, ports } = await open(["close"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={p.team} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		await p.loaded();
		assert.match(
			(await present("[data-switches-settings]")).textContent ?? "",
			/^Agents can give a program on their machine, .* its own link\. An owner sees and closes these links in the machine's Settings\.List forwards/,
		);
		assert.ok(document.querySelector("[data-ports-machine]") === null, "no machine's forwards here");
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
