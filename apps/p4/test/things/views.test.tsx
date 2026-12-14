// The views of workspaces, persons and groups as their hosts draw them (`src/things/views.ts`), on page stand-ins through
// their real hosts (the things plugin's `HostedView` and `PageView`): a workspace's view gets the workspace held with what its
// registration reads (`held.data.children` from the first draw), nothing drawn while it loads, and "Not available" once
// the reader isn't present any more; a person's view is drawn only where `Locate` places the person among the place's
// people, "Not available" elsewhere (the stand-in model places no person: the drawn case is the browser's,
// `plugins/things/test/person-page.test.ts`). Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { compareNames, BACKGROUND_CONTEXT as context, defineFacet, plugin } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import {
	HostedView,
	PageView,
	type PersonViewProps,
	personView,
	usePageView,
	type WorkspaceViewProps,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const anna = ids.person("anna");

const probe = plugin("p4-views-probe");
const probeMessages = probe.messages({ en: { children: "Children", person: "Person" } });
const CHILDREN_VIEW = probe.view("children");
const PERSON_VIEW = probe.view("person");

/** What the children view reads of its workspace. */
const CHILDREN = ["children"] as const;

/** Every draw of the children view: the names it was given, in order. */
const drawn: string[][] = [];

/** The workspace's children by name, from the `held` its host gives it. */
function ChildrenView({ held }: WorkspaceViewProps<typeof CHILDREN>) {
	const names = [...held.data.children.rows].sort(compareNames).map(({ name }) => name);
	drawn.push(names);
	return <p data-children="">{names.join(",")}</p>;
}

/** The person's row as Share's list has it at the place, from the `located` its host gives it. */
function PersonView({ located }: PersonViewProps) {
	return <p data-person="">{located.row.name}</p>;
}

const facet = defineFacet((_host, self) => {
	workspaceView(self, {
		id: CHILDREN_VIEW,
		title: probeMessages.message("children"),
		component: ChildrenView,
		read: CHILDREN,
	});
	personView(self, { id: PERSON_VIEW, title: probeMessages.message("person"), component: PersonView });
});

/** The team place as a target. */
const TEAM = { kind: "workspace", workspace: team } as const;

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** A page at `address` over Pi with `team` (two places in it) and the probe's views. */
function open(address: string): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: team,
						kind: ids.kind("pi.things.workspace"),
						name: "Team",
						children: [
							{ workspace: ids.workspace("b"), kind: ids.kind("pi.things.workspace"), name: "Beta" },
							{ workspace: ids.workspace("a"), kind: ids.kind("pi.things.workspace"), name: "Alpha" },
						],
					},
				],
			},
			builtIns: ["things"],
			facets: [{ name: "p4-views-probe", facet }],
			address,
		},
		context,
	);
}

describe("a workspace's view", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Hosted (a pane's view): the page host would leave a place gone while shown for the place above it.
	it("gets the workspace held with what it reads, from its first draw; Not available once the reader isn't present", async () => {
		drawn.length = 0;
		page = await open(`/w/${pi}`);
		page.render(<HostedView onPiece={() => {}} piece={[]} target={TEAM} view={CHILDREN_VIEW} />);
		await waitFor(() => assert.equal(document.querySelector("[data-children]")?.textContent, "Alpha,Beta"));
		// Drawn only once its hold was ready: never without the children it reads.
		assert.deepEqual(drawn[0], ["Alpha", "Beta"]);
		page.behavior.setTicks(team, "none");
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-children]") === null);
		assert.deepEqual(page.errors, []);
	});
});

describe("a person's view", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("is Not available where Locate places no person among the place's people", async () => {
		page = await open(`/w/${pi}/${team}/p/${anna}?view=${PERSON_VIEW}`);
		page.render(<Page />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-person]") === null);
		assert.deepEqual(page.errors, []);
	});
});
