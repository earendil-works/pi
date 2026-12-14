// The team's board and sessions views on page stand-ins (`/v1/testing/page`), each drawn as its host draws it (the
// team held): a list whose hold failed shows the failure's own words, never Not available. The
// team's rows offer Move to only where the reader has Move on the team. Run with
// `node --import @earendil-works/p4/v1/testing/page --test ./test/views.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SelectionList, ThingsList } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type Standing } from "@earendil-works/p4/v1/testing/page";
import { useWorkspace, type ViewRoute, type WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { Sessions } from "../sessions.tsx";
import { TeamBoard } from "../team-board.tsx";
import { TeamRows } from "../team-rows.tsx";
import teamWeb from "../web.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");

/** A view's route with no piece. */
const NO_ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The views under test, with the list each one shows. */
const VIEWS: readonly (readonly [string, ComponentType<WorkspaceViewProps>, { readonly name: string }])[] = [
	["the board", TeamBoard, ThingsList],
	["the sessions", Sessions, SelectionList],
];

/** Nothing read of the team: the views take only its id. */
const NO_READ = [] as const;

/** `View` of the team, drawn once the team is held, as its host draws it. */
function Hosted({ View }: { readonly View: ComponentType<WorkspaceViewProps> }) {
	const hold = useWorkspace(team, NO_READ);
	return hold.kind === "ready" ? <View held={hold.held} route={NO_ROUTE} workspace={team} /> : null;
}

/** A page over Pi with the team below it (the reader's `ticks` there, all by default) and one place in the team. */
async function teamPage(ticks?: Standing): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: team,
						kind: ids.kind("acme.team.team"),
						name: "Acme",
						...(ticks === undefined ? {} : { ticks }),
						children: [{ workspace: ids.workspace("child"), kind: ids.kind("acme.team.team"), name: "Child" }],
					},
				],
			},
			builtIns: ["things"],
			facets: [{ name: "rc-team", facet: teamWeb }],
			allowWarnings: "a failed list",
		},
		context,
	);
}

/** Makes every hold of `Type` the page takes fail with "test hold down". */
function failing(page: PageStandIns, Type: { readonly name: string }): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			if (args[0].name === Type.name) throw new Error("test hold down");
			return hold(...args);
		},
	});
}

describe("the team's lists say why they can't show", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	for (const [name, View, List] of VIEWS) {
		it(`${name}: a failed list shows its words, never a refusal`, async () => {
			page = await teamPage();
			failing(page, List);
			page.render(<Hosted View={View} />);
			await waitFor(() =>
				assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /test hold down/),
			);
			assert.ok(document.querySelector("[data-things-not-available]") === null, "a failure is never Not available");
		});
	}
});

// Astra, milestone 3: with no Move on the team, every row still offered a Move to whose move would be refused.
describe("the team's rows", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	it("offer Move to where the reader has Move on the team", async () => {
		page = await teamPage();
		page.render(<TeamRows team={team} />);
		await page.screen.findByRole("button", { name: "Move to…" });
	});

	it("offer no Move to without Move on the team", async () => {
		page = await teamPage([]);
		page.render(<TeamRows team={team} />);
		await page.screen.findByText("Child");
		assert.ok(page.screen.queryByRole("button", { name: "Move to…" }) === null, "no Move on the team: no Move to");
	});
});
