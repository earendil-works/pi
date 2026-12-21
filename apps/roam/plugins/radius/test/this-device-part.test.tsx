// This device's Radius agent on a machine's Settings (`this-device-part.tsx`, through `MachineSettingsExtras`) on page
// stand-ins: for an owner on This device's Settings, the switch under a Radius heading, its On (and an app's take-over)
// asked of the object; read only where the Settings are; nothing on another machine's Settings, nothing where the platform has no agent,
// and nothing for anyone the object doesn't admit (it admits owners only); signed out, it says why.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { type DeviceAgent, RadiusAccount } from "../contract.ts";
import { RadiusThisDevice } from "../own.ts";
import radiusWeb from "../web.tsx";

const pi = ids.workspace("pi");
const thisDevice = ids.thing("device", Machine);
const box = ids.thing("box", Machine);
const account = ids.thing("radius", RadiusAccount);

/** The part's switch. */
const SWITCH = "[data-radius-device-switch]";

describe("This device's Radius agent on a machine's Settings", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The parts of `machine`'s Settings, the agent standing as `device`, for an owner unless `owner` is false. */
	async function opened(
		machine: typeof thisDevice,
		device: DeviceAgent,
		{ owner = true, readOnly = false }: { readonly owner?: boolean; readonly readOnly?: boolean } = {},
	): Promise<PageStandIns> {
		const state = standInValue<DeviceAgent>(device);
		page = await pageStandIns(
			{
				as: { person: ids.person("olga"), name: "Olga", owner },
				builtIns: ["things", "preferences", "environments"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
				},
				facets: [{ name: "radius", facet: radiusWeb }],
				serve: [
					{
						serve: (host, calls) =>
							host.serve(
								RadiusThisDevice,
								(params, _principal, _admitted, self) => ({
									machine: constant(thisDevice),
									device: state.watch(self),
									setDevice: (args, ctx) =>
										calls.answer({ contract: RadiusThisDevice.name, params, method: "setDevice", args }, ctx),
									replaceDevice: (args, ctx) =>
										calls.answer(
											{ contract: RadiusThisDevice.name, params, method: "replaceDevice", args },
											ctx,
										),
									manageDevice: (args, ctx) =>
										calls.answer(
											{ contract: RadiusThisDevice.name, params, method: "manageDevice", args },
											ctx,
										),
								}),
								{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
							),
					},
				],
			},
			context,
		);
		page.render(
			<>
				<MachineSettingsExtras machine={machine} readOnly={readOnly} workspace={pi} />
				<Answered />
			</>,
		);
		return page;
	}

	it("offers an owner the switch on This device's Settings", async () => {
		const on = await opened(thisDevice, { kind: "off" });
		const control = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-radius-this-device] ${SWITCH}`);
			assert.ok(found !== null, "the switch");
			return found;
		});
		await on.user.click(control);
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.map(({ method, args }) => ({ method, args })),
				[{ method: "setDevice", args: { on: true } }],
			),
		);
		assert.deepEqual(on.errors, []);
	});

	it("lets an owner have this server's app take over an agent another manager runs", async () => {
		const on = await opened(thisDevice, {
			kind: "on",
			managedBy: "pi-roam",
			version: "1.9.0",
			service: "running",
			relay: "connected",
			notes: [],
			manager: { kind: "other", by: { kind: "command" }, handOver: { name: "Pi Roam" } },
		});
		const manage = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-radius-this-device] [data-radius-device-manage]");
			assert.ok(found !== null, "the offer");
			return found;
		});
		await on.user.click(manage);
		await waitFor(() =>
			assert.deepEqual(
				on.log.calls.map(({ method, args }) => ({ method, args })),
				[{ method: "manageDevice", args: {} }],
			),
		);
		assert.deepEqual(on.errors, []);
	});

	it("draws it read only where the Settings are", async () => {
		const on = await opened(thisDevice, { kind: "off" }, { readOnly: true });
		await waitFor(() => assert.ok(document.querySelector(SWITCH)?.hasAttribute("data-disabled") === true));
		assert.deepEqual(on.errors, []);
	});

	it("says why while the Pi is signed out", async () => {
		const on = await opened(thisDevice, { kind: "unavailable", why: "signedOut" });
		await waitFor(() =>
			assert.match(document.querySelector("[data-radius-device]")?.textContent ?? "", /Sign this Pi in to Radius/),
		);
		assert.deepEqual(on.errors, []);
	});

	it("links a signed-out owner to Global Radius even on inherited Settings, only while listed", async () => {
		const on = await opened(thisDevice, { kind: "unavailable", why: "signedOut" }, { readOnly: true });
		const link = await on.screen.findByRole("link", { name: "Open Global → Radius connection" });
		assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
		on.behavior.setTicks(account, []);
		await waitFor(() => assert.ok(on.screen.queryByText("Open Global → Radius connection") === null));
		assert.deepEqual(on.errors, []);
	});

	it("draws nothing on another machine, where the platform has none, or for anyone but an owner", async () => {
		for (const [machine, device, owner] of [
			[box, { kind: "off" }, true],
			[thisDevice, { kind: "unavailable", why: "platform" }, true],
			[thisDevice, { kind: "off" }, false],
		] as const) {
			const on = await opened(machine, device, { owner });
			await waitFor(() => assert.ok(document.querySelector("[data-answered]") !== null, "the object answered"));
			assert.ok(document.querySelector("[data-radius-this-device]") === null, `none for ${machine} ${device.kind}`);
			assert.deepEqual(on.errors, []);
			await on.close(context);
			page = undefined;
		}
	});
});

/** What the part's hold reads, read whole: the same object, so once this one answered, the part's has too. */
const READ = ["machine", "device"] as const;

/** Marks the page once the object answered the part's hold (ready or refused). */
function Answered() {
	const hold = useHeld(RadiusThisDevice, {}, READ);
	if (hold.kind === "loading") return null;
	// Used, so the read check sees the members read.
	const shown = hold.kind === "ready" ? `${hold.held.data.machine} ${hold.held.data.device.kind}` : hold.kind;
	return <span data-answered={shown} />;
}
