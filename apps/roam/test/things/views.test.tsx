// The views of workspaces, persons and groups as their hosts draw them (`src/things/views.ts`), in a page
// through their real hosts (the things plugin's `HostedView` and `PageView`): a workspace's view gets the workspace
// held with what its registration reads (`held.data.children` from the first draw), nothing drawn while it loads, "Not
// available" once the reader isn't present any more, a failed hold's words; an address naming the view holds what it
// reads with the workspace's first hold (no follow after it), and a new child then renders the view alone, not the
// page's decision; a person's and a group's view are drawn only where `Locate` places them among the place's people (or
// the group at its home), "Not available" elsewhere and a failed `Locate`'s words, the page's or mounted from their
// registries as a host mounts them (the drawn cases, `located` given,
// are the browser's, `plugins/things/test/person-view.test.ts` and `plugins/things/test/group-view.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	compareNames,
	defineFacet,
	type GroupId,
	Locate,
	type PersonId,
	plugin,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Place } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	type GroupViewProps,
	groupView,
	HostedView,
	PageView,
	type PersonViewProps,
	personView,
	useHostedRoute,
	usePageView,
	useRegistry,
	type WorkspaceViewProps,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useState } from "react";
import { GroupViews, PersonViews } from "../../src/things/views.ts";
import { BY, type Tree, worldPage } from "../world-page.tsx";

/** The case's places, a person and a group with no role there. */
let pi: WorkspaceId;
let team: WorkspaceId;
let anna: PersonId;
let crew: GroupId;

const probe = plugin("roam-views-probe");
const probeMessages = probe.messages({ en: { children: "Children", person: "Person", group: "Group" } });
const CHILDREN_VIEW = probe.view("children");
const PERSON_VIEW = probe.view("person");
const GROUP_VIEW = probe.view("group");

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
const teamTarget = () => ({ kind: "workspace", workspace: team }) as const;

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** Sets the tick `Ticker` draws. */
let tick: (n: number) => void = () => {};

/** Draws its tick: a case waits for it to know the page committed what was queued before the tick. */
function Ticker() {
	const [n, setN] = useState(0);
	useLayoutEffect(() => {
		tick = setN;
	}, []);
	return <p>{`tick ${n}`}</p>;
}

/** Commits tick `n` and waits for it: what was queued before it (a state change in an effect) is committed too. */
async function ticked(page: ComponentPage, n: number): Promise<void> {
	tick(n);
	await page.screen.findByText(`tick ${n}`);
}

/** The page of an Editor of Team (two places in it) at the address `at` makes, with the probe's views. */
async function open(at: () => string = () => `/w/${pi}`): Promise<ComponentPage> {
	const { page } = await worldPage(
		{ builtIns: ["things"], facets: [{ name: "roam-views-probe", facet }] },
		async (world: Tree) => {
			({ pi, team } = world);
			await world.place("Beta");
			await world.place("Alpha");
			anna = await world.someone("Leo");
			crew = await world.things.makeGroup({ name: "Crew", managedBy: BY });
			return { address: at() };
		},
	);
	return page;
}

describe("a workspace's view", () => {
	// Hosted (a pane's view): the page host would leave a place gone while shown for the place above it.
	it("gets the workspace held with what it reads, from its first draw; Not available once the reader isn't present", async () => {
		drawn.length = 0;
		const page = await open();
		page.render(<HostedView onPiece={() => {}} piece={[]} target={teamTarget()} view={CHILDREN_VIEW} />);
		await waitFor(() => assert.equal(document.querySelector("[data-children]")?.textContent, "Alpha,Beta"));
		// Drawn only once its hold was ready: never without the children it reads.
		assert.deepEqual(drawn[0], ["Alpha", "Beta"]);
		await page.setRole("none");
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-children]") === null);
	});

	// Astra and Opus, milestone 2: the view's read set came a wave after the workspace's hold.
	it("holds what an address's view reads with the workspace's first hold: no follow after it, no page render for a change of it", async () => {
		const page = await open(() => `/w/${pi}/${team}?view=${CHILDREN_VIEW}`);
		page.render(
			<>
				<Page />
				<Ticker />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-children]")?.textContent, "Alpha,Beta"));
		const holds = page.frames
			.holds()
			.filter(({ contract, params }) => contract === Workspace.name && params.includes(team));
		assert.equal(holds.length, 1, "one hold of the workspace");
		const follows = page.frames.sent().filter((frame) => frame.kind === "follow" && frame.id === holds[0]!.id);
		assert.equal(follows.length, 0, "its children came with the hold");
		// The page host's hold carries the view's read set but watches none of it: a new child renders the view alone. The
		// page's own holds settle after the view draws (each take's lease is a render of its holder, queued by the commit's
		// effects), so the case ticks until a tick's commit, which commits what was queued before it, renders neither the
		// page's decision (`Page`) nor its binding (`PageHostBinding`). A poll alone may run between a commit and the lease
		// renders its effects queued (a DOM change runs `waitFor`'s check at once).
		for (let n = 1; ; n++) {
			await ticked(page, n);
			if (page.rendered("Page").length + page.rendered("PageHostBinding").length === 0) break;
		}
		await page.things.makeWorkspace({ kind: Place.name, workspace: team, name: "Gamma", input: {}, by: BY });
		await waitFor(() => assert.equal(document.querySelector("[data-children]")?.textContent, "Alpha,Beta,Gamma"));
		assert.equal(page.rendered("Page").length, 0, "the page's decision renders not for a child");
		assert.equal(page.rendered("PageHostBinding").length, 0, "nor the page host's binding");
	});

	it("draws a failed hold's words, not the view", async () => {
		const page = await open();
		page.calls.refuseHolds(Workspace, "The team can't be held.");
		page.render(<HostedView onPiece={() => {}} piece={[]} target={teamTarget()} view={CHILDREN_VIEW} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /The team can't be held\./),
		);
		assert.ok(document.querySelector("[data-children]") === null);
	});
});

describe("a person's view", () => {
	it("is Not available where Locate places no person among the place's people", async () => {
		const page = await open(() => `/w/${pi}/${team}/p/${anna}?view=${PERSON_VIEW}`);
		page.render(<Page />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-person]") === null);
	});
});

describe("a person's and a group's registered view", () => {
	// Mounted from their registries as a host mounts them, so the view's own `Locate` (not a hosted order's) answers.
	for (const [what, Wrapper] of [
		["person", RegisteredPerson],
		["group", RegisteredGroup],
	] as const) {
		const wrapper = what === "person" ? "LocatedPersonView" : "LocatedGroupView";
		it(`locates the ${what} itself: Not available where Locate places none`, async () => {
			const page = await open();
			page.render(<Wrapper />);
			await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
			assert.notEqual(page.rendered(wrapper).length, 0, `the ${what}'s registered view drew it`);
			assert.ok(document.querySelector("[data-person],[data-group]") === null);
		});

		it(`draws a failed Locate's words for the ${what}`, async () => {
			const page = await open();
			page.calls.refuseHolds(Locate, `${what} lookup down`);
			page.render(<Wrapper />);
			await waitFor(() =>
				assert.match(
					document.querySelector("[data-error-line]")?.textContent ?? "",
					new RegExp(`${what} lookup down`),
					`a registered ${what} view draws a failed Locate's words`,
				),
			);
			assert.notEqual(page.rendered(wrapper).length, 0, `the ${what}'s registered view drew it`);
			assert.ok(document.querySelector("[data-person],[data-group]") === null);
		});
	}
});

/** The person view as its registry has it (`LocatedPersonView` around `PersonView`), given anna at the team place. */
function RegisteredPerson() {
	const entry = useRegistry(PersonViews)?.get(PERSON_VIEW)?.value;
	const route = useHostedRoute(entry?.route, NO_PIECE, ignorePiece);
	return entry === undefined ? null : <entry.component person={anna} route={route} workspace={team} />;
}

/** The group view as its registry has it (`LocatedGroupView` around `GroupView`), given crew at the team place. */
function RegisteredGroup() {
	const entry = useRegistry(GroupViews)?.get(GROUP_VIEW)?.value;
	const route = useHostedRoute(entry?.route, NO_PIECE, ignorePiece);
	return entry === undefined ? null : <entry.component group={crew} route={route} workspace={team} />;
}

const NO_PIECE: readonly string[] = [];

/** A piece change: none in these cases. */
function ignorePiece(): void {}
