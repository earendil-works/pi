// Home's provider choice (`provider-choice.tsx`), the first run's "Pi needs a model to work", on page stand-ins: a common
// provider's row pressed starts its browser sign-in, and while it waits on the provider's page the row says so with
// Cancel until the attempt has the provider's address; then Auth's steps under the row show it as a link with
// "Waiting for you to sign in…" under it, the row keeping Cancel: the way there where the host or the browser refused
// the tab the press opened (the Mac app's web view gives none).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	type Attempt,
	type AttemptId,
	CredentialSignIn,
	type FlowChoice,
	flowOf,
} from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInValue,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { messages } from "../messages.ts";
import { ProviderChoice } from "../provider-choice.tsx";

const pi = ids.workspace("pi");

/** OpenAI's flow, as the providers plugin names it after its kind. */
const FLOW = flowOf(builtInKindOf("openai")!);
// SAFETY: an attempt id the stand-in server answers with, as the server's would be.
const ATTEMPT = "attempt-1" as AttemptId;

/** The provider's sign-in page, the attempt's address. */
const PROVIDER = "https://auth.openai.com/oauth/authorize?client_id=pi";

/** OpenAI's one method: a sign-in in the browser (its label any message: one method's label never shows). */
const METHODS: FlowChoice["methods"] = [{ method: "oauth", label: messages.message("signedIn"), browser: true }];

/** The attempt waiting on the provider's page, its address among its notices once `addressed`. */
function waiting(addressed: boolean): Attempt {
	return {
		status: "working",
		attempt: ATTEMPT,
		flow: FLOW,
		method: "oauth",
		thing: null,
		target: "",
		chose: null,
		prompt: null,
		notices: addressed ? [{ type: "auth_url", url: PROVIDER }] : [],
	};
}

/** The person's sign-ins offering OpenAI's flow alone; a start sets the attempt waiting, with no address yet. */
function signIns(attempt: StandInValue<Attempt | null>): StandIn {
	return {
		serve: (host, calls) =>
			host.serve(
				CredentialSignIn,
				(_params, _principal, _admitted, self) => ({
					flows: constant([{ flow: FLOW, methods: METHODS }]),
					attempt: attempt.watch(self),
					start: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "start", args });
						attempt.set(waiting(false));
						return ATTEMPT;
					},
					answer: async () => null,
					cancel: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "cancel", args });
						attempt.set(null);
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
}

describe("Home's provider choice", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows the provider's address as a link under a row waiting on it, the tab refused", async () => {
		const attempt = standInValue<Attempt | null>(null);
		page = await pageStandIns(
			{
				builtIns: ["things", "auth"],
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Pi", things: [] },
				serve: [signIns(attempt)],
			},
			context,
		);
		// The Mac app's web view (or a popup blocker) refuses the tab the press opens.
		const opens: string[] = [];
		window.open = (url) => {
			opens.push(String(url));
			return null;
		};
		page.render(<ProviderChoice models={undefined} onSignedIn={() => {}} pi={pi} radius={undefined} />);
		await page.user.click(await page.screen.findByRole("button", { name: /OpenAI/ }));
		const row = await page.screen.findByRole("listitem", { name: "OpenAI" });
		assert.equal(row.dataset.state, "waiting");
		assert.equal(row.querySelector("output")?.textContent, "Waiting for you to sign in…");
		assert.deepEqual(opens, ["about:blank"], "the tab asked for in the press");
		assert.ok(document.querySelector("[data-providers-open]") === null, "no address before the attempt has one");
		attempt.set(waiting(true));
		const link = await page.screen.findByRole("link", { name: /Open OpenAI to sign in/ });
		assert.deepEqual([link.getAttribute("href"), link.getAttribute("target")], [PROVIDER, "_blank"]);
		// The status moves under the link, said once; the row keeps its Cancel.
		assert.equal(
			document.querySelector("[data-providers-attempt='working']")?.textContent,
			"1Open OpenAI to sign in↗Waiting for you to sign in…",
		);
		const waitingRow = page.screen.getByRole("listitem", { name: "OpenAI" });
		assert.ok(waitingRow.querySelector("output") === null, "the row says it no more");
		assert.equal(page.screen.getAllByText("Waiting for you to sign in…").length, 1);
		// Cancel ends the wait, and the address goes with it.
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await page.screen.findByRole("button", { name: /OpenAI/ });
		assert.ok(document.querySelector("[data-providers-open]") === null, "the address gone with the wait");
		const calls = page.log.calls.filter(({ method }) => method === "start" || method === "cancel");
		assert.deepEqual(
			calls.map(({ method }) => method),
			["start", "cancel"],
		);
		assert.deepEqual(page.errors, []);
	});
});
