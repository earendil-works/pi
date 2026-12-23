// This device's Radius agent in Global → Radius's machines (`device-agent-rows.tsx`, `account-machines.tsx`) in a
// page of its own on the real server, signed in to a stand-in Radius, the agent's commands a stand-in's
// (`pi-env-stand-in.ts`): off, the owner's switch adds it; on and installed by a Pi, its state and the install's notes show and the
// switch removes it at once; installed by hand, Off asks first, naming that, and removes it only once confirmed; an
// agent of another account says which Radius and offers Replace, after a question; revoked says it was removed at
// Radius and offers the uninstall of one installed by hand; an Admin who is no
// owner reads the state and may change nothing. The listing's row of This device's agent says This device and offers
// no Add to Pi. None for the platform: `no-device-agent.test.tsx`.
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { gone, present } from "../../../test/world-page.tsx";
import { RadiusAccount } from "../contract.ts";
import { AccountPart, accountPage, callsOf, readOnly } from "./account-world.tsx";
import type { StandInStatus } from "./pi-env-stand-in.ts";
import { agentCalls, agentIs, radiusLists, signedIn } from "./radius-case.node.ts";

/** The switch. */
const SWITCH = "[data-radius-device-switch]";

/** The agent's machine at Radius. */
const STUDIO = { serverId: "00000000-0000-0000-0000-000000000001", name: "studio", status: "online" } as const;

/** Waits until the rows are drawn as `kind`. */
const shows = (kind: string) => present(`[data-radius-device="${kind}"]`);

/** The agent's status as an install of the Pi's account leaves it, `more` of its own. */
const enrolled = (more: Partial<StandInStatus> = {}) => agentIs({ kind: "enrolled", server: STUDIO.serverId, more });

/** Radius took its registration away, as the agent installed by hand says it. */
const REVOKED: Partial<StandInStatus> = {
	managedBy: null,
	relay: { relay: "revoked", pid: 1, serverId: STUDIO.serverId, updatedAt: "2026-12-18T10:00:00Z" },
};

/** The page's part, the Pi signed in, the agent as `agent` left it. */
async function opened(agent: () => Promise<void> = async () => {}, owner = true) {
	const { page, at } = await accountPage({ owner, signIn: signedIn, before: agent });
	page.render(<AccountPart {...at} />);
	await present("[data-radius-device]");
	await page.loaded();
	return page;
}

describe("This device's agent in Global → Radius", () => {
	it("lets the owner add this device to Radius", async () => {
		const page = await opened(() =>
			agentIs({
				kind: "off",
				state: {
					notes: ["Lingering is off: run `loginctl enable-linger`."],
					enrollAs: { serverId: STUDIO.serverId, organizationId: "org-1", principalId: "principal-1" },
				},
			}),
		);
		await shows("off");
		await page.user.click(await present(SWITCH));
		await shows("on");
		assert.equal((await present("[data-radius-device-relay]")).textContent, "Online · pi-env 1.9.0");
		assert.match((await present("[data-radius-device-note]")).textContent ?? "", /enable-linger/);
		assert.deepEqual(callsOf(page), [{ method: "setDevice", args: { on: true } }]);
	});

	it("removes an agent a Pi installed at once", async () => {
		const page = await opened(enrolled);
		await shows("on");
		await page.user.click(await present(SWITCH));
		await shows("off");
		assert.deepEqual(callsOf(page), [{ method: "setDevice", args: { on: false } }]);
		assert.ok(document.querySelector("[data-radius-device-confirm]") === null, "no question");
	});

	it("asks before removing an agent installed by hand, naming that", async () => {
		const page = await opened(() => enrolled({ managedBy: null }));
		await shows("on");
		assert.equal(
			(await present("[data-radius-device-relay]")).textContent,
			"Online · Installed by hand · pi-env 1.9.0",
		);
		await page.user.click(await present(SWITCH));
		const sheet = await present('[data-radius-device-confirm="remove"]');
		assert.match(sheet.textContent ?? "", /installed by hand/);
		assert.deepEqual(callsOf(page), [], "nothing before the answer");
		await page.user.click(await present('[data-radius-device-confirm="remove"] [data-things-confirm-go]'));
		await shows("off");
		assert.deepEqual(callsOf(page), [{ method: "setDevice", args: { on: false } }]);
	});

	it("closes the question if a live update withdraws the action", async () => {
		const page = await opened(() => enrolled({ managedBy: null }));
		await shows("on");
		await page.user.click(await present(SWITCH));
		await present('[data-radius-device-confirm="remove"]');
		await enrolled();
		await gone("[data-radius-device-confirm]");
		assert.deepEqual(callsOf(page), []);
	});

	it("holds both controls during uninstall and allows retry with the stored state after a refusal", async () => {
		const page = await opened(() => enrolled(REVOKED));
		await shows("revoked");
		const uninstalling = page.calls.hold(RadiusAccount.contract, "setDevice");
		const uninstall = (await present("[data-radius-device-uninstall]")) as HTMLButtonElement;
		await page.user.click(uninstall);
		await waitFor(() => assert.ok(uninstall.disabled && readOnly(SWITCH)));
		uninstalling.refuse(new Error("Could not uninstall"));
		await page.screen.findByText("Could not uninstall");
		await shows("revoked");
		assert.ok(!uninstall.disabled && !readOnly(SWITCH));
	});

	it("says which Radius another account's agent is connected to, and replaces it once confirmed", async () => {
		const page = await opened(() => enrolled({ gateway: "https://other.example", name: "studio" }));
		await shows("other");
		assert.match((await present("[data-radius-device-other]")).textContent ?? "", /“studio”.*other\.example/);
		assert.ok(readOnly(SWITCH), "no switch for another's agent");
		await page.user.click(await present("[data-radius-device-replace]"));
		const replacing = page.calls.hold(RadiusAccount.contract, "replaceDevice");
		await page.user.click(await present('[data-radius-device-confirm="replace"] [data-things-confirm-go]'));
		await replacing.made;
		assert.deepEqual(callsOf(page), [{ method: "replaceDevice", args: {} }]);
		replacing.release();
	});

	it("says an agent installed by hand was removed at Radius, and uninstalls it on request", async () => {
		const page = await opened(() => enrolled(REVOKED));
		assert.match((await shows("revoked")).textContent ?? "", /removed at Radius/);
		assert.equal(readOnly(SWITCH), false, "it may be added again");
		await page.user.click(await present("[data-radius-device-uninstall]"));
		await shows("off");
		assert.deepEqual(callsOf(page), [{ method: "setDevice", args: { on: false } }]);
		assert.deepEqual(
			(await agentCalls()).filter(({ args }) => args[0] === "uninstall").map(({ args }) => args),
			[["uninstall", "--keep-registration", "--force"]],
		);
	});

	it("shows an Admin who is no owner the state, offering no change", async () => {
		const page = await opened(() => enrolled({ gateway: "https://other.example", name: null }), false);
		await shows("other");
		await page.loaded();
		assert.ok(readOnly(SWITCH));
		assert.ok(document.querySelector("[data-radius-device-replace]") === null, "no Replace");
	});

	it("lists This device's agent's machine as This device, with no Add to Pi", async () => {
		const page = await opened(async () => {
			await enrolled();
			await radiusLists([STUDIO]);
		});
		const row = await present(`[data-radius-machine="${STUDIO.serverId}"]`);
		assert.match(row.querySelector('[data-radius-in-pi="thisDevice"]')?.textContent ?? "", /This device/);
		await page.loaded();
		assert.ok(row.querySelector("[data-radius-add]") === null, "no Add to Pi");
	});
});
