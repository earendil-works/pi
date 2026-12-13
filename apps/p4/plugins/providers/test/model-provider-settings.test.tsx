// A linked Radius provider uses Global → Radius, not its own sign-in. Only readers with access can open it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/p4/v1";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { builtInKindOf } from "../contract.ts";
import { own } from "./own-ids.ts";

const pi = ids.workspace("pi");
const account = ids.thing("account", RadiusAccount);
const Radius = builtInKindOf("radius")!;
const linked = ids.thing("linked", Radius);
const standalone = ids.thing("standalone", Radius);

function Provider({ thing }: { readonly thing: typeof linked }) {
	return (
		<>
			<ThingPart part="Status" thing={thing} workspace={pi} />
			<ThingPart part="Settings" thing={thing} workspace={pi} />
		</>
	);
}

describe("a Radius model provider", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [
						{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
						{ thing: linked, kind: Radius.name, name: "Radius models", ticks: ["manage", "read"] },
						{ thing: standalone, kind: Radius.name, name: "Personal", ticks: ["manage", "read"] },
					],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				serve: [
					standIn(Radius, ({ thing, answer }) => ({
						info: constant({
							providerType: own.providerType("radius"),
							providerName: "Radius",
							method: "oauth",
							status: "signedIn",
							models: [],
						}),
						source: constant({ kind: thing === linked ? "radius" : "stored" }),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("opens Global → Radius instead of offering a sign-in, even with Manage on the provider", async () => {
		page.render(<Provider thing={linked} />);
		await page.screen.findByText("Linked to Global Radius");
		const open = await page.screen.findByRole("link", { name: "Open Global → Radius" });
		assert.ok(page.screen.queryByText("Sign in again") === null);
		assert.equal(open.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
		assert.deepEqual(page.errors, []);
	});

	it("drops the link when the reader loses access, keeping the status and models", async () => {
		page.render(<Provider thing={linked} />);
		await page.screen.findByText("Open Global → Radius");
		page.behavior.setTicks(account, []);
		await waitFor(() => assert.ok(page.screen.queryByText("Open Global → Radius") === null));
		page.screen.getByText("Linked to Global Radius");
		page.screen.getByText("Models");
		assert.ok(page.screen.queryByText("Sign in again") === null);
		assert.deepEqual(page.errors, []);
	});

	it("keeps a standalone provider's own sign-in", async () => {
		page.render(<Provider thing={standalone} />);
		await page.screen.findByText("Signed in · subscription");
		await page.screen.findByText("Sign in again");
		assert.ok(page.screen.queryByText("Open Global → Radius") === null);
		assert.deepEqual(page.errors, []);
	});
});
