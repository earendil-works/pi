// This device's Radius agent on a machine's Settings (`this-device-part.tsx`, through `MachineSettingsExtras`) in a
// page of its own on the real server, the agent's commands a stand-in's (`pi-env-stand-in.ts`): for an owner on This
// device's Settings, the switch under a Radius heading, its On asked of the object; read only where the Settings are;
// nothing on another machine's Settings, and nothing for anyone the object doesn't admit (it admits owners only);
// signed out, it says why, with a link to the Radius thing once Pi lists it.
// Nothing where the platform has no agent: `no-device-agent.test.tsx`.
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThingsList } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { RadiusThisDevice } from "../own.ts";
import { signedIn } from "./radius-case.node.ts";
import { deviceParts } from "./this-device-world.tsx";

/** The part's switch. */
const SWITCH = "[data-radius-device-switch]";

describe("This device's Radius agent on a machine's Settings", () => {
	it("offers an owner the switch on This device's Settings", async () => {
		const { page } = await deviceParts({ before: signedIn });
		const setting = page.calls.hold(RadiusThisDevice, "setDevice");
		await page.user.click(await present(`[data-radius-this-device] ${SWITCH}`));
		assert.deepEqual((await setting.made).args[0], { on: true });
		setting.refuse(new Error("Not now"));
		await page.screen.findByText("Not now");
	});

	it("draws it read only where the Settings are", async () => {
		await deviceParts({ readOnly: true, before: signedIn });
		await present(`${SWITCH}[data-disabled]`);
	});

	it("says why while the Pi is signed out", async () => {
		await deviceParts();
		assert.match((await present("[data-radius-device]")).textContent ?? "", /Sign this Pi in to Radius/);
	});

	it("links a signed-out owner to Global Radius even on inherited Settings, only while listed", async () => {
		// The Radius thing belongs to Pi and can't leave its list: not listed is before that list answers.
		const { page, pi, account } = await deviceParts({ readOnly: true, listed: false });
		await present("[data-radius-this-device]");
		await waitFor(() =>
			assert.ok(
				page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === ThingsList.name),
				"Pi's list is asked for",
			),
		);
		assert.ok(page.screen.queryByText("Open Global → Radius connection") === null, "no link before Pi lists it");
		page.frames.release();
		const link = await page.screen.findByRole("link", { name: "Open Global → Radius connection" });
		assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
	});

	it("draws nothing on another machine", async () => {
		await deviceParts({ machine: ids.thing("box", Machine), before: signedIn });
		assert.ok(document.querySelector("[data-radius-this-device]") === null, "none for another machine");
	});

	it("draws nothing for anyone but an owner", async () => {
		await deviceParts({ owner: false, before: signedIn });
		assert.ok(document.querySelector("[data-radius-this-device]") === null, "none for an Admin");
	});
});
