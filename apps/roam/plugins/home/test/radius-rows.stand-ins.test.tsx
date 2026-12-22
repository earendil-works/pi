// Home's Radius rows (`radius-rows.tsx`) on page stand-ins, the Pi signed in to Radius: opening this Pi from anywhere is
// a switch, off while remote access is off; the owner turning it on and off calls the Radius thing's `setRemote`, the
// switch following remote access. The first run's offer (`RemoteOffer`) is that switch's row alone, turning it on the
// same way, and nothing while the Pi is not signed in to Radius.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { type AccountState, RadiusAccount, RadiusMachineRow } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusRows, RemoteOffer } from "../radius-rows.tsx";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The machines' order on the Radius thing. */
const Rows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/** Remote access as a case sets it. */
const remote = standInValue<boolean>(false);

/** The remote access switch. */
const SWITCH = "[data-home-remote]";

const checked = () => document.querySelector(SWITCH)?.getAttribute("aria-checked");

/** Signed in to Radius. */
const SIGNED_IN: AccountState = {
	status: "signedIn",
	user: "owner@example.com",
	organization: "Example",
	gateway: "https://radius.example",
};

/** The page: Pi with the Radius thing, signed in unless given, read by its owner (Manage). */
function radiusPage(state: AccountState = SIGNED_IN) {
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
					account: () => constant(state),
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

	it("asks in the first run with the switch's row alone, turning remote access on", async () => {
		page = await radiusPage();
		page.render(<RemoteOffer pi={pi} />);
		await waitFor(() => assert.equal(checked(), "false", "off at first"));
		assert.equal(document.querySelectorAll("[data-home-remote-offer] > label").length, 1, "one row");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "true", "on"));
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[{ method: "setRemote", args: { on: true } }],
		);
		assert.deepEqual(page.errors, []);
	});

	it("asks nothing in the first run while the Pi is not signed in to Radius", async () => {
		page = await radiusPage({ status: "signedOut" });
		page.render(
			<>
				<RemoteOffer pi={pi} />
				<RadiusRows pi={pi} />
				<SignedOutRead />
			</>,
		);
		await page.screen.findByText("signed out");
		assert.ok(document.querySelector("[data-home-remote-offer]") === null, "no offer");
		assert.ok(document.querySelector(SWITCH) === null, "no switch");
		assert.deepEqual(page.errors, []);
	});
});

/** A line once the Radius thing reads signed out (one reference with the offer's). */
function SignedOutRead() {
	const hold = useThing(RadiusAccount, pi, account, ["account"]);
	return hold.kind === "ready" && hold.held.data.account.status === "signedOut" ? <output>signed out</output> : null;
}
