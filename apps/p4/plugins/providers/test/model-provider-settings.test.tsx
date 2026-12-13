// A linked Radius provider uses Global → Radius, not its own sign-in. Only readers with access can open it. A standalone
// provider's Sign in again whose finished attempt `signInAgain` refuses says why inside its sheet, which stays open.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf, ThingPart } from "@earendil-works/p4/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/p4/v1/web/auth";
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

/** The sign-in form's stand-in: a press that hands a finished attempt on (the form is the auth plugin's). */
function FinishedSignIn({ onDone }: SignInFormProps) {
	return (
		<button data-finished-sign-in="" onClick={() => onDone("attempt-1" as AttemptId)} type="button">
			Finish
		</button>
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
				components: [componentOf(SignInForm, FinishedSignIn)],
				// `signInAgain` refused: no answer for it.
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

	it("says a refused Sign in again inside its sheet, which stays open", async () => {
		page.render(<Provider thing={standalone} />);
		await page.user.click(await page.screen.findByText("Sign in again"));
		await page.user.click(await page.screen.findByRole("button", { name: "Finish" }));
		const sheetError = () =>
			document
				.querySelector("[data-finished-sign-in]")
				?.closest("[role='dialog']")
				?.querySelector("[data-error-line]")?.textContent;
		await waitFor(() => assert.ok((sheetError() ?? "") !== "", "the refusal shows in the sheet"));
		assert.ok(document.querySelector("[data-finished-sign-in]") !== null, "the sheet stays open");
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["signInAgain"],
		);
		assert.deepEqual(page.errors, []);
	});
});
