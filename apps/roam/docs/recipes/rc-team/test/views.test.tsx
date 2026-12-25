// The team's board, sessions and documents views in a page of a real browser on a real Pi, each drawn as its host draws it
// (the team held): a list whose hold failed shows the failure's own words, never Not available; the documents say where
// each one is, a hidden team's too. The team's rows offer Move to only where the reader has Move on the team. Run with
// `node --import @earendil-works/pi-roam/v1/testing/register --test ./test/views.test.tsx`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SelectionList, ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useWorkspace, type ViewRoute, type WorkspaceViewProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { Team } from "../contract.ts";
import { Documents } from "../documents.tsx";
import { Sessions } from "../sessions.tsx";
import { TeamBoard } from "../team-board.tsx";
import { TeamRows } from "../team-rows.tsx";

/** A view's route with no piece. */
const NO_ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The views under test, with the list each one shows. */
const VIEWS: readonly (readonly [string, ComponentType<WorkspaceViewProps>, { readonly name: string }])[] = [
	["the board", TeamBoard, ThingsList],
	["the sessions", Sessions, SelectionList],
	["the documents", Documents, SelectionList],
];

/** Nothing read of the team: the views take only its id. */
const NO_READ = [] as const;

/** `View` of `team`, drawn once the team is held, as its host draws it. */
function Hosted({ View, team }: { readonly View: ComponentType<WorkspaceViewProps>; readonly team: WorkspaceId }) {
	const hold = useWorkspace(team, NO_READ);
	return hold.kind === "ready" ? <View held={hold.held} route={NO_ROUTE} workspace={team} /> : null;
}

/** Who wrote the test's rows: a plugin. */
const BY = { kind: "plugin", plugin: ids.plugin("acme.team") } as const;

/** A page of someone with role `as`, with the team Acme and one more in it, Child. */
async function teamPage(as: ComponentPageOptions["as"] = "editor") {
	const page = await componentPage({ as });
	const make = (name: string, workspace: WorkspaceId) =>
		page.things.makeWorkspace({ kind: Team.name, workspace, name, input: {}, by: BY });
	const acme = await make("Acme", page.team);
	await make("Child", acme);
	return { page, acme };
}

describe("the team's documents", () => {
	it("show each with its place, one shared alone from a team hidden from the reader too", async () => {
		const { page, acme } = await teamPage("viewer");
		const vault = await page.things.makeWorkspace({
			kind: Team.name,
			workspace: acme,
			name: "Vault",
			input: {},
			by: BY,
		});
		await page.things.setPrivate({ workspace: vault, private: true });
		const file = (workspace: WorkspaceId, name: string) =>
			page.things.make({ kind: DocumentKind.name, workspace, name, input: {}, by: BY });
		await file(acme, "open");
		const secret = await file(vault, "secret");
		page.render(<Hosted View={Documents} team={acme} />);
		const rows = () =>
			[...document.querySelectorAll("[data-team-document]")].map((link) => link.parentElement?.textContent);
		await waitFor(() => assert.deepEqual(rows(), ["openAcme"]));
		const party = { kind: "person", person: page.person } as const;
		await page.things.setRole({ workspace: vault, thing: secret, party, role: "viewer", source: BY, by: BY });
		await waitFor(() => assert.deepEqual(rows(), ["secretVault", "openAcme"], "the newest first"));
	});
});

describe("the team's lists say why they can't show", () => {
	for (const [name, View, List] of VIEWS) {
		it(`${name}: a failed list shows its words, never a refusal`, async () => {
			const { page, acme } = await teamPage();
			// Every new hold of the list's contract fails with these words.
			page.calls.refuseHolds(List, "The list is down.");
			page.render(<Hosted View={View} team={acme} />);
			await waitFor(() =>
				assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /The list is down\./),
			);
			assert.ok(document.querySelector("[data-things-not-available]") === null, "a failure is never Not available");
		});
	}
});

// Astra, milestone 3: with no Move on the team, every row still offered a Move to whose move would be refused.
describe("the team's rows", () => {
	it("offer Move to where the reader has Move on the team", async () => {
		const { page, acme } = await teamPage();
		page.render(<TeamRows team={acme} />);
		await page.screen.findByRole("button", { name: "Move to…" });
	});

	it("offer no Move to without Move on the team", async () => {
		const { page, acme } = await teamPage("viewer");
		page.render(<TeamRows team={acme} />);
		await page.screen.findByText("Child");
		await page.loaded();
		assert.ok(page.screen.queryByRole("button", { name: "Move to…" }) === null, "no Move on the team: no Move to");
	});
});
