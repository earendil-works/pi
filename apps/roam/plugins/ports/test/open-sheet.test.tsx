// "Forward a port" (`open-sheet.tsx`) on page stand-ins: the access choice applies on submit, and Enter in a field
// uses Forward's validation and duplicate-submit guard. The sheet in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { findByRole, waitFor } from "@testing-library/dom";
import { PortsKind, type PortsSwitch } from "../contract.ts";
import { OpenSheet } from "../open-sheet.tsx";

const pi = ids.workspace("pi");
const forwards = ids.thing("forwards", PortsKind);
const machine = "machine-1" as MachineId;

/** The tools' switches off: none. */
const ALL_ON: PortsSwitch[] = [];

/** The sheet over the forwards thing, as its Settings part opens it for an owner. */
function Sheet() {
	const hold = useThing(PortsKind, pi, forwards, []);
	const manage = hold.kind === "ready" ? hold.held.can.manage : undefined;
	return manage === undefined ? null : (
		<OpenSheet machine={machine} name="Build box" manage={manage} onClose={() => {}} />
	);
}

/** The port field, once the sheet shows. */
function portField(): Promise<HTMLInputElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-ports-port]");
		assert.ok(found !== null, "the port field");
		return found;
	});
}

describe("Forward a port", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The sheet on a page whose `open` waits for `answered`; the opens it was asked for, as they are made. */
	async function opened(
		answered: Promise<void>,
	): Promise<{ readonly on: PageStandIns; readonly opens: () => number }> {
		const on = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: forwards, kind: PortsKind.name, name: "Port forwards", ticks: ["manage"] }],
				},
				serve: [
					standIn(PortsKind, ({ answer }) => ({
						open: (args, ctx) => answer("open", args, ctx),
						setPublic: (args, ctx) => answer("setPublic", args, ctx),
						close: (args, ctx) => answer("close", args, ctx),
						forwardsOn: (args, ctx) => answer("forwardsOn", args, ctx),
						forwardPort: (args, ctx) => answer("forwardPort", args, ctx),
						closePort: (args, ctx) => answer("closePort", args, ctx),
						disabled: () => constant(ALL_ON),
						switchTool: (args, ctx) => answer("switchTool", args, ctx),
					})),
				],
				answers: async (call) => {
					if (call.method !== "open") return undefined;
					await answered;
					return {
						forward: "forward-1",
						port: 5173,
						name: "",
						public: false,
						opened: null,
						url: null,
						publicUrl: null,
					};
				},
			},
			context,
		);
		page = on;
		on.render(<Sheet />);
		return { on, opens: () => on.log.calls.filter((call) => call.method === "open").length };
	}

	it("sends one forward for two Enters while the first is under way", async () => {
		const answered = Promise.withResolvers<void>();
		const { on, opens } = await opened(answered.promise);
		await on.user.type(await portField(), "5173{Enter}");
		await waitFor(() => assert.equal(opens(), 1));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ports-submit]")?.getAttribute("aria-busy"), "true", "Forward held"),
		);
		await on.user.keyboard("{Enter}");
		await on.user.type(document.querySelector<HTMLInputElement>("[data-ports-name]")!, "web{Enter}");
		assert.equal(opens(), 1, "no second forward while the first is under way");
		answered.resolve();
	});

	it("sends nothing for a port that is none", async () => {
		const { on, opens } = await opened(Promise.resolve());
		await on.user.type(await portField(), "99999{Enter}");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-ports-open-sheet]")?.textContent?.includes("Enter a port number")),
		);
		assert.equal(opens(), 0);
	});

	it("rejects a name that would be truncated and sends the corrected draft with Enter", async () => {
		const { on, opens } = await opened(Promise.resolve());
		await on.user.type(await portField(), "5173");
		const name = document.querySelector<HTMLInputElement>("[data-ports-name]")!;
		await on.user.type(name, `${"a".repeat(41)}{Enter}`);
		await on.screen.findByText("Use at most 40 characters.");
		assert.equal(opens(), 0);
		await on.user.clear(name);
		await on.user.type(name, "Preview{Enter}");
		await waitFor(() => assert.equal(opens(), 1));
		assert.deepEqual(on.log.calls.find(({ method }) => method === "open")?.args, {
			machine,
			port: 5173,
			name: "Preview",
			public: false,
		});
	});

	it("applies the access checkbox when the form is submitted", async () => {
		const { on, opens } = await opened(Promise.resolve());
		const access = await findByRole(document.body, "checkbox", { name: "Anyone with the link" });
		assert.equal(access.getAttribute("aria-checked"), "false");
		await on.user.type(await portField(), "5173");
		await on.user.click(access);
		assert.equal(opens(), 0);
		await on.user.click(await findByRole(document.body, "button", { name: "Forward" }));
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.filter(({ method }) => method === "open").map(({ args }) => args),
				[{ machine, port: 5173, public: true }],
			),
		);
	});
});
