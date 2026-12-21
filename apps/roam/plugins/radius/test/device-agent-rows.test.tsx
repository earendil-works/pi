// This device's Radius agent in Global → Radius's machines (`device-agent-rows.tsx`, `account-machines.tsx`) on page
// stand-ins: off, the owner's switch adds it; on and installed by a Pi, its state and the install's notes show and the
// switch removes it at once; another manager than this server's is named, an app's server offers to take it over, and
// says when its background item is off; installed by hand, Off asks first, naming that, and removes it only once
// confirmed; an agent of another account says which Radius and offers Replace, after a question; revoked says it was removed at
// Radius and offers the uninstall of one installed by hand, another manager's saying it removes it; none for the platform draws nothing; an Admin who is no
// owner reads the state and may change nothing. The listing's row of This device's agent says This device and offers
// no Add to Pi.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { AgentManager, DeviceAgent, RadiusMachineRow } from "../contract.ts";
import { AccountPart, accountPage, device, Rows, readOnly } from "./account-stand-ins.tsx";

/** The switch. */
const SWITCH = "[data-radius-device-switch]";

/** The agent on, as the server judged its `manager`, with `notes`. */
const on = (manager: AgentManager, notes: string[] = []): DeviceAgent => ({
	kind: "on",
	managedBy: "pi-roam",
	version: "1.9.0",
	service: "running",
	relay: "connected",
	notes,
	manager,
});

const THIS: AgentManager = { kind: "this" };
const BY_HAND: AgentManager = { kind: "other", by: { kind: "hand" }, handOver: null };

/** The agent's state line. */
const line = () => document.querySelector("[data-radius-device-relay]")?.textContent;

/** How the rows stand, once drawn. */
function shown(): Promise<string | undefined> {
	return waitFor(() => {
		const rows = document.querySelector<HTMLElement>("[data-radius-device]");
		assert.ok(rows !== null, "the agent's rows");
		return rows.dataset.radiusDevice;
	});
}

/** The calls the page made. */
const calls = (page: PageStandIns) => page.log.calls.map(({ method, args }) => ({ method, args }));

describe("This device's agent in Global → Radius", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("lets the owner add this device to Radius", async () => {
		page = await accountPage({
			owner: true,
			answers: (call) => {
				if (call.method !== "setDevice") return undefined;
				device.set(on(THIS, ["Lingering is off: run `loginctl enable-linger`."]));
				return null;
			},
		});
		page.render(<AccountPart />);
		assert.equal(await shown(), "off");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-radius-device]")?.getAttribute("data-radius-device"), "on"),
		);
		assert.equal(document.querySelector("[data-radius-device-relay]")?.textContent, "Online · pi-env 1.9.0");
		assert.match(document.querySelector("[data-radius-device-note]")?.textContent ?? "", /enable-linger/);
		assert.deepEqual(calls(page), [{ method: "setDevice", args: { on: true } }]);
		assert.deepEqual(page.errors, []);
	});

	it("removes an agent a Pi installed at once", async () => {
		page = await accountPage({ owner: true });
		device.set(on(THIS));
		page.render(<AccountPart />);
		assert.equal(await shown(), "on");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.deepEqual(calls(page!), [{ method: "setDevice", args: { on: false } }]));
		assert.ok(document.querySelector("[data-radius-device-confirm]") === null, "no question");
		assert.deepEqual(page.errors, []);
	});

	it("lets the owner have this server's app take over an agent another manager runs", async () => {
		page = await accountPage({
			owner: true,
			answers: (call) => {
				if (call.method !== "manageDevice") return undefined;
				device.set(on(THIS));
				return null;
			},
		});
		device.set(on({ kind: "other", by: { kind: "command" }, handOver: { name: "Pi Roam Dev" } }));
		page.render(<AccountPart />);
		assert.equal(await shown(), "on");
		assert.equal(line(), "Online · Managed by the pi-roam command · pi-env 1.9.0");
		await page.user.click(await page.screen.findByText("Let Pi Roam Dev run the agent"));
		await waitFor(() => assert.equal(line(), "Online · pi-env 1.9.0"));
		assert.ok(document.querySelector("[data-radius-device-manage]") === null, "nothing more to offer");
		assert.deepEqual(calls(page), [{ method: "manageDevice", args: {} }]);
		assert.deepEqual(page.errors, []);
	});

	it("says when this server's app has its background item off, linking to Login Items", async () => {
		page = await accountPage({ owner: true });
		device.set(on({ kind: "loginItemOff", app: { name: "Pi Roam Dev" } }));
		page.render(<AccountPart />);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-radius-device-login-item-off]")?.textContent ?? "",
				/^Pi Roam Dev's background item is off, so this device can't be reached/,
			),
		);
		assert.equal(
			document.querySelector("[data-radius-device-login-items]")?.getAttribute("href"),
			"x-apple.systempreferences:com.apple.LoginItems-Settings.extension",
		);
		device.set(on(THIS));
		await waitFor(() => assert.ok(document.querySelector("[data-radius-device-login-items]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("names another app running it, offers no hand-over on the command line's server, and removes it at once", async () => {
		page = await accountPage({ owner: true });
		device.set(on({ kind: "other", by: { kind: "named", name: "com.earendil.pi-roam.dev" }, handOver: null }));
		page.render(<AccountPart />);
		assert.equal(await shown(), "on");
		assert.equal(line(), "Online · Managed by com.earendil.pi-roam.dev · pi-env 1.9.0");
		assert.ok(document.querySelector("[data-radius-device-manage]") === null, "no hand-over");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.deepEqual(calls(page!), [{ method: "setDevice", args: { on: false } }]));
		assert.ok(document.querySelector("[data-radius-device-confirm]") === null, "no question");
		assert.deepEqual(page.errors, []);
	});

	it("asks before removing an agent installed by hand, naming that", async () => {
		page = await accountPage({ owner: true });
		device.set(on(BY_HAND));
		page.render(<AccountPart />);
		assert.equal(await shown(), "on");
		assert.equal(
			document.querySelector("[data-radius-device-relay]")?.textContent,
			"Online · Installed by hand · pi-env 1.9.0",
		);
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		const sheet = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-radius-device-confirm="remove"]');
			assert.ok(found !== null, "the question");
			return found;
		});
		assert.match(sheet.textContent ?? "", /installed by hand/);
		assert.deepEqual(calls(page), [], "nothing before the answer");
		await page.user.click(sheet.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.deepEqual(calls(page!), [{ method: "setDevice", args: { on: false } }]));
		assert.deepEqual(page.errors, []);
	});

	it("closes the question if a live update withdraws the action", async () => {
		page = await accountPage({ owner: true });
		device.set(on(BY_HAND));
		page.render(<AccountPart />);
		assert.equal(await shown(), "on");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.ok(document.querySelector('[data-radius-device-confirm="remove"]') !== null));
		device.set(on(THIS));
		await waitFor(() => assert.ok(document.querySelector("[data-radius-device-confirm]") === null));
		assert.deepEqual(calls(page), []);
		assert.deepEqual(page.errors, []);
	});

	it("holds both controls during uninstall and allows retry with the stored state after a refusal", async () => {
		const gate = Promise.withResolvers<null>();
		page = await accountPage({ owner: true, answers: () => gate.promise });
		device.set({ kind: "revoked", managedBy: null, by: { kind: "hand" } });
		page.render(<AccountPart />);
		assert.equal(await shown(), "revoked");
		const uninstall = document.querySelector<HTMLButtonElement>("[data-radius-device-uninstall]")!;
		await page.user.click(uninstall);
		await waitFor(() => assert.ok(uninstall.disabled && readOnly(SWITCH)));
		gate.reject(new Error("Could not uninstall"));
		await page.screen.findByText("Could not uninstall");
		assert.equal(await shown(), "revoked");
		assert.ok(!uninstall.disabled && !readOnly(SWITCH));
		assert.deepEqual(page.errors, []);
	});

	it("says which Radius another account's agent is connected to, and replaces it once confirmed", async () => {
		page = await accountPage({ owner: true });
		device.set({ kind: "other", gateway: "https://other.example", name: "studio" });
		page.render(<AccountPart />);
		assert.equal(await shown(), "other");
		assert.match(document.querySelector("[data-radius-device-other]")?.textContent ?? "", /“studio”.*other\.example/);
		assert.ok(readOnly(SWITCH), "no switch for another's agent");
		await page.user.click(document.querySelector<HTMLElement>("[data-radius-device-replace]")!);
		const sheet = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-radius-device-confirm="replace"]');
			assert.ok(found !== null, "the question");
			return found;
		});
		await page.user.click(sheet.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.deepEqual(calls(page!), [{ method: "replaceDevice", args: {} }]));
		assert.deepEqual(page.errors, []);
	});

	it("says an agent installed by hand was removed at Radius, and uninstalls it on request", async () => {
		page = await accountPage({ owner: true });
		device.set({ kind: "revoked", managedBy: null, by: { kind: "hand" } });
		page.render(<AccountPart />);
		assert.equal(await shown(), "revoked");
		assert.match(document.querySelector("[data-radius-device]")?.textContent ?? "", /removed at Radius/);
		assert.equal(readOnly(SWITCH), false, "it may be added again");
		await page.user.click(document.querySelector<HTMLElement>("[data-radius-device-uninstall]")!);
		await waitFor(() => assert.deepEqual(calls(page!), [{ method: "setDevice", args: { on: false } }]));
		assert.deepEqual(page.errors, []);
	});

	it("says another manager's revoked agent is its manager's to remove, offering no uninstall", async () => {
		page = await accountPage({ owner: true });
		page.render(<AccountPart />);
		for (const [by, words] of [
			[{ kind: "command" }, /managed by the pi-roam command, whose Pi removes it/],
			[
				{ kind: "named", name: "com.earendil.pi-roam.dev" },
				/managed by com\.earendil\.pi-roam\.dev, which removes it/,
			],
		] as const) {
			device.set({ kind: "revoked", managedBy: "pi-roam", by });
			await waitFor(() => assert.match(document.querySelector("[data-radius-device]")?.textContent ?? "", words));
			assert.ok(document.querySelector("[data-radius-device-uninstall]") === null, "no uninstall");
			assert.equal(readOnly(SWITCH), false, "it may be added again");
		}
		assert.deepEqual(page.errors, []);
	});

	it("draws nothing where the platform has no agent", async () => {
		page = await accountPage({ owner: true });
		device.set({ kind: "unavailable", why: "platform" });
		page.render(<AccountPart />);
		await waitFor(() => assert.ok(document.querySelector("[data-radius-sync]") !== null, "the machines drawn"));
		assert.ok(document.querySelector("[data-radius-device]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("shows an Admin who is no owner the state, offering no change", async () => {
		page = await accountPage({ owner: false });
		device.set({ kind: "other", gateway: "https://other.example", name: null });
		page.render(<AccountPart />);
		assert.equal(await shown(), "other");
		assert.ok(readOnly(SWITCH));
		assert.ok(document.querySelector("[data-radius-device-replace]") === null, "no Replace");
		assert.deepEqual(page.errors, []);
	});

	it("lists This device's agent's machine as This device, with no Add to Pi", async () => {
		const studio: RadiusMachineRow = {
			server: "00000000-0000-0000-0000-000000000001",
			name: "studio",
			status: "online",
			lastSeenAt: "2026-12-13T10:00:00Z",
			inPi: "thisDevice",
		};
		page = await accountPage({ owner: true, machines: standInRows("machines", Rows, [studio]) });
		page.render(<AccountPart />);
		const row = await waitFor(() => {
			const found = document.querySelector(`[data-radius-machine="${studio.server}"]`);
			assert.ok(found !== null, "the row");
			return found;
		});
		assert.match(row.querySelector('[data-radius-in-pi="thisDevice"]')?.textContent ?? "", /This device/);
		assert.ok(row.querySelector("[data-radius-add]") === null, "no Add to Pi");
		assert.deepEqual(page.errors, []);
	});
});
