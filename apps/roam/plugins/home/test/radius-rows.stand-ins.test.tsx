// Home's Radius rows (`radius-rows.tsx`) on page stand-ins, the Pi signed in to Radius: opening this Pi from anywhere is
// a switch, off while remote access is off; the owner turning it on and off calls the Radius thing's `setRemote`, the
// switch following remote access.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { RadiusAccount, RadiusMachineRow } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { RadiusRows } from "../radius-rows.tsx";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The machines' order on the Radius thing. */
const Rows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/** Remote access as a case sets it. */
const remote = standInValue<boolean>(false);

/** The remote access switch. */
const SWITCH = "[data-home-remote]";

const checked = () => document.querySelector(SWITCH)?.getAttribute("aria-checked");

/** The page: Pi with the Radius thing, signed in, read by its owner (Manage). */
function radiusPage() {
	remote.set(false);
	const machines = standInRows("machines", Rows, []);
	return pageStandIns(
		{
			builtIns: ["things"],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
			},
			kinds: [RadiusAccount],
			answers: (call) => {
				if (call.method !== "setRemote") return undefined;
				remote.set((call.args as { on: boolean }).on);
				return null;
			},
			serve: [
				machines,
				standIn(RadiusAccount, ({ self, answer }) => ({
					account: () =>
						constant({
							status: "signedIn" as const,
							user: "owner@example.com",
							organization: "Example",
							gateway: "https://radius.example",
						}),
					sync: () => constant(true),
					listing: () => constant({ kind: "listed" as const }),
					machines: () => machines.list(self, "machines").value,
					models: () => constant(true),
					tools: () => constant(false),
					remote: () => remote.watch(self),
					remoteStatus: () => constant({ status: "off" as const }),
					remoteName: () => constant({ chosen: null, device: "studio" }),
					device: () => constant({ kind: "off" as const }),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
					setSync: (args, ctx) => answer("setSync", args, ctx),
					addMachine: (args, ctx) => answer("addMachine", args, ctx),
					enroll: (args, ctx) => answer("enroll", args, ctx),
					setModels: (args, ctx) => answer("setModels", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					setRemote: (args, ctx) => answer("setRemote", args, ctx),
					setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
					setDevice: (args, ctx) => answer("setDevice", args, ctx),
					replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
					manageDevice: (args, ctx) => answer("manageDevice", args, ctx),
				})),
			],
		},
		context,
	);
}

describe("Home's Radius rows", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("turns opening this Pi from anywhere on and off with a switch, off at first", async () => {
		page = await radiusPage();
		page.render(<RadiusRows pi={pi} />);
		await waitFor(() => assert.equal(checked(), "false", "off at first"));
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "true", "on"));
		await waitFor(() => assert.equal(document.querySelector(SWITCH)?.hasAttribute("data-disabled"), false));
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "false", "off again"));
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "setRemote", args: { on: true } },
				{ method: "setRemote", args: { on: false } },
			],
		);
		assert.deepEqual(page.errors, []);
	});
});
