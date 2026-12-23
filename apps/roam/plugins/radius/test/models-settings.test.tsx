// Radius's models in Pi on their Settings face (`models-settings.tsx`) in a page of its own on the real server,
// signed in to a stand-in Radius: signed in through Global → Radius, their models, and "Open Global → Radius connection" instead of a sign-in of their own, even with Manage on the provider;
// the row only for a reader let in on the Radius thing; why its models can't be listed while so (the
// words given to the part: `models-lists.test.ts` brings the state about); the status while
// Global → Radius needs a sign-in; when the gateway's list was last fetched, live, with Refresh for Manage only, and a
// refused Refresh saying why under the list; neither while the Pi has no usable sign-in; and its prompt cache settings,
// changed with Manage.
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IdOf, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { BY, present, worldPage } from "../../../test/world-page.tsx";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { messages } from "../messages.ts";
import { RadiusModelsSettings, SETTINGS_READ } from "../models-settings.tsx";
import { ownerElsewhere } from "./account-world.tsx";
import { radiusAnswers, signedIn } from "./radius-case.node.ts";

type RadiusModelsId = IdOf<typeof RadiusModels>;

/** Where Radius's models and its account are. */
type At = { readonly pi: WorkspaceId; readonly models: RadiusModelsId; readonly account: ThingId };

/** The provider's status line and Settings part, as its face shows them. */
function Provider({ pi, models }: At) {
	return (
		<>
			<ThingPart part="Status" thing={models} workspace={pi} />
			<ThingPart part="Settings" thing={models} workspace={pi} />
		</>
	);
}

/**
 * The page over Radius's models in Pi, its reader with Manage on them (or Read alone) and on the Radius thing; Radius
 * lists one model, "radius-1", unless `listed` is false: then it answers no list.
 */
async function opened({ manage = true, listed = true }: { readonly manage?: boolean; readonly listed?: boolean } = {}) {
	await radiusAnswers({ models: ["radius-1"], configDown: !listed });
	const { page, at } = await worldPage(
		{
			as: "outsider",
			builtIns: ["things", "mentions", "transcript", "preferences", "providers", "environments", "auth", "radius"],
		},
		async ({ pi, role, things }) => {
			await role(pi, "viewer");
			await signedIn();
			const rowOf = async (kind: { readonly name: string }) =>
				waitFor(async () => {
					const row = (await things.placesIn(pi)).find((row) => row.kind === kind.name);
					if (row === undefined) throw new Error(`no ${kind.name} in Pi`);
					return row.thing;
				});
			const account = await rowOf(RadiusAccount);
			// The kept thing of the kind.
			const models = (await rowOf(RadiusModels)) as RadiusModelsId;
			await role(pi, "admin", { thing: account });
			if (manage) await role(pi, "admin", { thing: models });
			return { at: { pi, models, account } satisfies At };
		},
	);
	page.render(<Provider {...at} />);
	await present("[data-radius-models-settings]");
	if (listed) await waitFor(() => assert.match(refreshed(), /20\d\d/u));
	await page.loaded();
	return { page, at };
}

/** The refresh time's row's value now. */
const refreshed = () => document.querySelector("[data-providers-models-refreshed]")?.textContent ?? "";

/** The page's calls of Radius's models, in order. */
const callsOf = (page: ComponentPage) =>
	page.calls.log.flatMap(({ contract, method, args }) =>
		contract === RadiusModels.contract.name ? [[method, args[0]]] : [],
	);

/** Signs the Pi out of Radius, as its owner does elsewhere. */
const signedOut = ({ pi, account }: At) => ownerElsewhere({ workspace: pi, thing: account as never }, "signOut", {});

describe("Radius's models' Settings face", () => {
	it("opens Global → Radius instead of offering a sign-in, even with Manage on the provider", async () => {
		const { page, at } = await opened();
		await page.screen.findByText("Signed in through Global → Radius connection");
		const open = await page.screen.findByRole("link", { name: "Open Global → Radius connection" });
		assert.equal(open.getAttribute("href"), `/at/w/${at.pi}/t/${at.account}/settings`);
		await page.screen.findByText("Models");
		assert.ok(page.screen.queryByText("Sign in again") === null);
	});

	it("drops the row when the reader loses access to the Radius thing, keeping the status and models", async () => {
		const { page, at } = await opened();
		await page.screen.findByText("Open Global → Radius connection");
		await page.things.setRole({
			workspace: at.pi,
			thing: at.account,
			party: { kind: "person", person: page.person },
			role: "none",
			source: BY,
			by: BY,
		});
		await waitFor(() => assert.ok(page.screen.queryByText("Open Global → Radius connection") === null));
		page.screen.getByText("Signed in through Global → Radius connection");
		page.screen.getByText("Models");
	});

	it("says why Radius's models can't be listed while so", async () => {
		const { page, at } = await opened();
		page.render(<Unlisted {...at} />);
		await page.screen.findByText("Radius's models can't be listed right now.");
		assert.ok(page.screen.queryByText("pi-ai's provider won't load") === null);
		await page.user.click(await page.screen.findByRole("button", { name: "Details" }));
		await page.screen.findByText("pi-ai's provider won't load");
	});

	it("says Global → Radius needs a sign-in while the Pi is signed out", async () => {
		const { page, at } = await opened();
		await page.screen.findByText("Signed in through Global → Radius connection");
		await signedOut(at);
		await page.screen.findByText("Global → Radius connection needs a sign-in");
	});

	it("shows its prompt cache settings, changed with Manage", async () => {
		const { page } = await opened();
		await page.screen.findByText("Prompt cache");
		await page.user.click(await page.screen.findByRole("combobox", { name: /Cache retention/ }));
		await page.user.click(await page.screen.findByRole("option", { name: "Long (1 hour)" }));
		await waitFor(() => assert.equal(callsOf(page).length, 1));
		await page.loaded();
		await page.user.click(await page.screen.findByRole("switch", { name: /Keep cache warm/ }));
		await waitFor(() =>
			assert.deepEqual(callsOf(page), [
				["setPromptCache", { retention: "long" }],
				["setPromptCache", { warm: false }],
			]),
		);
	});
});

/** The part over what the server gives, but for its models, which can't be listed. */
function Unlisted({ pi, models }: At) {
	const hold = useThing(RadiusModels, pi, models, SETTINGS_READ);
	if (hold.kind !== "ready") return null;
	const { held } = hold;
	const catalog = {
		kind: "failed",
		message: messages.message("modelsUnlisted"),
		details: "pi-ai's provider won't load",
	} as const;
	return (
		<RadiusModelsSettings
			held={{ ...held, data: { ...held.data, info: { ...held.data.info, catalog } } }}
			kept={null}
			readOnly={false}
			route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			thing={models}
			workspace={pi}
		/>
	);
}

describe("when Radius's models were last refreshed", () => {
	it("says the gateway's list wasn't fetched yet, then when it was, live, with no Refresh without Manage", async () => {
		const { page, at } = await opened({ manage: false, listed: false });
		await waitFor(() => assert.match(refreshed(), /Models last refreshedNot yet/u));
		await radiusAnswers({ configDown: false });
		await ownerCalls(RadiusModels.name, { workspace: at.pi, thing: at.models }, "refreshModels", {});
		await waitFor(() => assert.match(refreshed(), /Models last refreshed.*20\d\d/u));
		await page.screen.findByText("Short (5 minutes)");
		await page.loaded();
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models without Manage");
		assert.ok(page.screen.queryByRole("combobox") === null);
	});

	it("refreshes with Manage", async () => {
		const { page } = await opened();
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() => assert.deepEqual(callsOf(page), [["refreshModels", {}]]));
	});

	it("shows neither the time nor Refresh while the Pi has no usable sign-in", async () => {
		const { page, at } = await opened();
		await page.screen.findByText("Refresh models");
		await signedOut(at);
		await page.screen.findByText("Global → Radius connection needs a sign-in");
		await waitFor(() => assert.ok(page.screen.queryByText("Models last refreshed") === null, "no time"));
		await page.loaded();
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models");
	});

	it("says why under the list when a Refresh is refused", async () => {
		const { page } = await opened();
		await radiusAnswers({ configDown: true });
		await page.user.click(await page.screen.findByText("Refresh models"));
		const error = await page.screen.findByText("Couldn't refresh the models. Try again later.");
		const cache = await page.screen.findByText("Prompt cache");
		assert.ok(
			error.compareDocumentPosition(cache) & Node.DOCUMENT_POSITION_FOLLOWING,
			"the failure belongs to Refresh, before the cache",
		);
		await radiusAnswers({ configDown: false });
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() => assert.ok(!error.isConnected));
	});
});
