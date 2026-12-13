// The Radius thing's machines (`account-machines.tsx`) on page stand-ins: with 20 machines listed, one going offline
// renders that machine's row alone, though every listing arrives as new row objects (the rows take each machine's
// fields, never its object). The machines in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusAccountSettings } from "../account-settings.tsx";
import { type AccountMachine, type MachineListing, RadiusAccount } from "../contract.ts";
import { RadiusLogin } from "../own.ts";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The Radius thing's Settings part, held as its host holds it, read only. */
function Account() {
	const hold = useThing(RadiusAccount, pi, account, []);
	return hold.kind === "ready" ? (
		<RadiusAccountSettings held={hold.held} readOnly route={NO_ROUTE} thing={account} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** Machine `n` of the listing, online and in Pi. */
const machine = (n: number): AccountMachine => ({
	server: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}` as AccountMachine["server"],
	name: `machine ${n}`,
	status: "online",
	lastSeenAt: "2026-12-13T10:00:00Z",
	inPi: "made",
});

describe("the Radius thing's machines on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("renders only the machine that changed, every listing new objects", async () => {
		const first = Array.from({ length: 20 }, (_, n) => machine(n));
		const machines = standInValue<MachineListing>({ kind: "listed", machines: first });
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
				},
				serve: [
					standIn(RadiusAccount, ({ self, answer }) => ({
						account: () =>
							constant({
								status: "signedIn",
								provider: ids.thing("radius-login", RadiusLogin),
								user: "owner",
								organization: "org",
								gateway: "https://radius.example",
							}),
						sync: () => constant(true),
						machines: () => machines.watch(self),
						tools: () => constant(false),
						remote: () => constant(false),
						remoteStatus: () => constant({ status: "off" }),
						signIn: (args, ctx) => answer("signIn", args, ctx),
						signInWith: (args, ctx) => answer("signInWith", args, ctx),
						signOut: (args, ctx) => answer("signOut", args, ctx),
						setSync: (args, ctx) => answer("setSync", args, ctx),
						addMachine: (args, ctx) => answer("addMachine", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						setRemote: (args, ctx) => answer("setRemote", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<Account />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-radius-machine]").length, 20));
		page.rendered("MachineRow");
		machines.set({
			kind: "listed",
			machines: first.map((row, n) => (n === 0 ? { ...row, status: "offline" } : { ...row })),
		});
		await waitFor(() => assert.equal(document.querySelectorAll('[data-radius-status="offline"]').length, 1));
		assert.deepEqual(page.rendered("MachineRow"), [first[0]!.server]);
		assert.deepEqual(page.errors, []);
	});
});
