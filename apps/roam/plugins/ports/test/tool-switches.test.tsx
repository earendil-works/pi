// The agents' port forward tools' switches on the page (`tool-switches.tsx`) on page stand-ins, Pi's port forwards and
// Anna an Editor of them: the Settings part words them as every agent tools kind's are (the note, one row per tool in a
// person's words, then Agents pick their own tools), each on unless switched off, and a flip switches its switch alone,
// `manage`'s too; a reader without Edit sees them with nothing to flip. The make form starts all on and hands over the
// switches as flipped.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, PluginError } from "@earendil-works/pi-roam/v1";
import { MachineRow, Machines } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { messages, PortsKind, type PortsSwitch } from "../contract.ts";
import { PortsMake } from "../tool-switches.tsx";

const pi = ids.workspace("pi");
const ports = ids.thing("ports", PortsKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** `Machines` at Pi: none, so the part shows only the switches. */
const NO_MACHINES: StandIn = (() => {
	const rows = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), []);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: rows.list(self, "machines").value }),
				{ admit: () => constant(allow({})) },
			);
		},
	};
})();

/**
 * A page with Pi's port forwards switching off `off`, Anna holding them with `ticks`; a flip lands as the value takes
 * it.
 */
async function open(off: PortsSwitch[], ticks: string[], beforeSwitch?: () => Promise<void>): Promise<PageStandIns> {
	const disabled = standInValue<PortsSwitch[]>(off);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			// The ports' page facet contributes tool cards to the transcript's registries, and the transcript's to the
			// preferences'; the switches' Manage row is the harness's.
			builtIns: ["things", "environments", "preferences", "transcript", "harness", "ports"],
			viewport: DESKTOP,
			kinds: [PortsKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks }],
			},
			serve: [
				NO_MACHINES,
				standIn(PortsKind, ({ answer, self }) => ({
					open: (args, ctx) => answer("open", args, ctx),
					setPublic: (args, ctx) => answer("setPublic", args, ctx),
					close: (args, ctx) => answer("close", args, ctx),
					forwardsOn: (args, ctx) => answer("forwardsOn", args, ctx),
					forwardPort: (args, ctx) => answer("forwardPort", args, ctx),
					closePort: (args, ctx) => answer("closePort", args, ctx),
					disabled: () => disabled.watch(self),
					switchTool: async ({ tool, on }) => {
						await beforeSwitch?.();
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
				})),
			],
		},
		context,
	);
	return page;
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
		const p = await open(["close"], ["read", "edit"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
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
			p.log.calls.filter((call) => call.method === "switchTool").map((call) => call.args),
			[
				{ tool: "open", on: false },
				{ tool: "manage", on: false },
			],
		);
		assert.deepEqual(p.errors, []);
	});

	it("keep the saved choice during a refused write, then apply a retry", async () => {
		const reply = Promise.withResolvers<void>();
		let attempts = 0;
		const p = await open([], ["read", "edit"], async () => {
			if (++attempts === 1) {
				await reply.promise;
				throw new PluginError("pi.ports.refused", "refused", {
					message: messages.message("notLetIn"),
					details: "",
				});
			}
		});
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={pi} />);
		const toggle = await p.screen.findByRole("switch", { name: "List forwards" });
		await p.user.click(toggle);
		await waitFor(() => assert.ok(toggle.hasAttribute("data-disabled")));
		assert.equal(toggle.getAttribute("aria-checked"), "true");
		reply.resolve();
		await p.screen.findByRole("alert");
		assert.equal(toggle.getAttribute("aria-checked"), "true");
		await p.user.click(toggle);
		await waitFor(() => assert.equal(toggle.getAttribute("aria-checked"), "false"));
		assert.ok(p.screen.queryByRole("alert") === null);
		assert.deepEqual(p.errors, []);
	});

	it("show a reader without Edit the switches with nothing to flip", async () => {
		const p = await open(["list"], ["read"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={ports} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="list"]')!);
		assert.deepEqual(rows()[0]?.[2], false, "still off");
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "switchTool"),
			[],
		);
		assert.deepEqual(p.errors, []);
	});
});

describe("the port forwards' make form", () => {
	it("starts Override here from the saved tools and changes only a checkbox draft", async () => {
		const p = await open(["close"], ["read", "edit"]);
		const states: MakeState<{ readonly disabled?: PortsSwitch[] }>[] = [];
		p.render(
			<PortsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				overrides={ports}
				workspace={pi}
			/>,
		);
		const close = await p.screen.findByRole("checkbox", { name: "Close forwards" });
		assert.equal(close.getAttribute("aria-checked"), "false");
		assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: ["close"] } });
		await p.user.click(close);
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: [] } }));
		assert.equal(p.log.calls.filter((call) => call.method === "switchTool").length, 0);
		assert.deepEqual(p.errors, []);
	});

	it("starts with every switch on and hands over the switches as flipped", async () => {
		const p = await open([], ["read", "edit"]);
		const states: MakeState<{ readonly disabled?: PortsSwitch[] }>[] = [];
		p.render(
			<PortsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={pi}
			/>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 4, "the rows drawn"));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: [] } });
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="list"]')!);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { disabled: ["list", "manage"] } }));
		assert.deepEqual(p.errors, []);
	});
});
