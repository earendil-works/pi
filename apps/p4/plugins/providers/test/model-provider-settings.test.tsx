// A model provider's Settings face: its own sign-in, and a Sign in again whose finished attempt `signInAgain` refuses
// says why inside its sheet, which stays open.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf, ThingPart } from "@earendil-works/p4/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/p4/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { builtInKindOf } from "../contract.ts";
import { own } from "./own-ids.ts";

const pi = ids.workspace("pi");
const Radius = builtInKindOf("radius")!;
const standalone = ids.thing("standalone", Radius);

function Provider({ thing }: { readonly thing: typeof standalone }) {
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
					things: [{ thing: standalone, kind: Radius.name, name: "Personal", ticks: ["manage", "read"] }],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				// `signInAgain` refused: no answer for it.
				serve: [
					standIn(Radius, ({ answer }) => ({
						info: constant({
							providerType: own.providerType("radius"),
							providerName: "Radius",
							method: "oauth",
							status: "signedIn",
							models: [],
						}),
						source: constant({ kind: "stored" as const }),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("keeps a standalone provider's own sign-in", async () => {
		page.render(<Provider thing={standalone} />);
		await page.screen.findByText("Signed in · subscription");
		await page.screen.findByText("Sign in again");
		await page.screen.findByText("Models");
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
