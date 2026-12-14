// The views of workspaces, persons and groups as their hosts draw them (`src/things/views.ts`), on page stand-ins
// through their real hosts (the things plugin's `HostedView` and `PageView`): a workspace's view gets the workspace held
// with what its registration reads (`held.data.children` from the first draw), nothing drawn while it loads, "Not
// available" once the reader isn't present any more, a failed hold's words; an address naming the view holds what it
// reads with the workspace's first hold (no follow after it); a person's and a group's view are drawn only where
// `Locate` places them among the place's people (or the group at its home), "Not available" elsewhere, hosted or the
// page's (the stand-in model places no person and no group: the drawn cases, `located` given, are the browser's,
// `plugins/things/test/person-view.test.ts` and `plugins/things/test/group-view.test.ts`). Run with
// `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { compareNames, BACKGROUND_CONTEXT as context, defineFacet, plugin, Workspace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import {
	type GroupViewProps,
	groupView,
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
const probeMessages = probe.messages({ en: { children: "Children", person: "Person", group: "Group" } });
const CHILDREN_VIEW = probe.view("children");
const PERSON_VIEW = probe.view("person");
const GROUP_VIEW = probe.view("group");
const crew = ids.group("crew");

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

/** The group's path's end, from the `located` its host gives it. */
function GroupView({ located }: GroupViewProps) {
	return <p data-group="">{located.path.length}</p>;
}

const facet = defineFacet((_host, self) => {
	workspaceView(self, {
		id: CHILDREN_VIEW,
		title: probeMessages.message("children"),
		component: ChildrenView,
		read: CHILDREN,
	});
	personView(self, { id: PERSON_VIEW, title: probeMessages.message("person"), component: PersonView });
	groupView(self, { id: GROUP_VIEW, title: probeMessages.message("group"), component: GroupView });
});

/** The team place as a target. */
const TEAM = { kind: "workspace", workspace: team } as const;

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** A page at `address` over Pi with `team` (two places in it) and the probe's views; see `pageStandIns`'s. */
function open(address: string, allowWarnings?: string): Promise<PageStandIns> {
	return pageStandIns(
		{
			...(allowWarnings === undefined ? {} : { allowWarnings }),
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

	// Astra and Opus, milestone 2: the view's read set came a wave after the workspace's hold.
	it("holds what an address's view reads with the workspace's first hold: no follow after it", async () => {
		page = await open(`/w/${pi}/${team}?view=${CHILDREN_VIEW}`);
		page.render(<Page />);
		await waitFor(() => assert.equal(document.querySelector("[data-children]")?.textContent, "Alpha,Beta"));
		const holds = page.frames
			.holds()
			.filter(({ contract, params }) => contract === Workspace.name && params.includes(team));
		assert.equal(holds.length, 1, "one hold of the workspace");
		const follows = page.frames.sent().filter((frame) => frame.kind === "follow" && frame.id === holds[0]!.id);
		assert.equal(follows.length, 0, "its children came with the hold");
		assert.deepEqual(page.errors, []);
	});

	it("draws a failed hold's words, not the view", async () => {
		page = await open(`/w/${pi}`, "a hold the test breaks is reported");
		const hold = page.host.hold.bind(page.host);
		Object.assign(page.host, {
			hold: (...args: Parameters<typeof hold>) => {
				if (args[0].name === Workspace.name) throw new Error("test hold down");
				return hold(...args);
			},
		});
		page.render(<HostedView onPiece={() => {}} piece={[]} target={TEAM} view={CHILDREN_VIEW} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /test hold down/),
		);
		assert.ok(document.querySelector("[data-children]") === null);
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

describe("hosted, a person's and a group's view", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	for (const [what, target, view] of [
		["person", { kind: "person", workspace: team, person: anna }, PERSON_VIEW],
		["group", { kind: "group", workspace: team, group: crew }, GROUP_VIEW],
	] as const) {
		it(`locates the ${what} itself: Not available where Locate places none`, async () => {
			page = await open(`/w/${pi}`);
			page.render(<HostedView onPiece={() => {}} piece={[]} target={target} view={view} />);
			await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
			assert.ok(document.querySelector("[data-person],[data-group]") === null);
			assert.deepEqual(page.errors, []);
		});
	}
});
