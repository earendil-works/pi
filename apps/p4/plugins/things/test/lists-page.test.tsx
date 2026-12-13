// `useTargetNames` (`lists-page.ts`) on page stand-ins: workspaces and things by id, as the person may hold them (a
// place they stand at, present or inert; a thing they are let in on, at its place; none for the rest), held in chunks
// of `TARGET_NAMES_CHUNK` in the order given: ids appended add a chunk and keep the earlier chunks' rows (their holds
// unchanged), a reorder inside one chunk keeps the others', a rename changes that one row; the answer is one object
// while nothing changed, also over a new array of the same ids. The World's side of it: `test/things/target-names-view.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	TARGET_NAMES_CHUNK,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type TargetNamesAnswer, useTargetNames } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const kind = ids.kind("test.area");

/** `n` places right below Pi, `w0` to `w<n-1>`, the person present in each. */
const places = (n: number) =>
	Array.from({ length: n }, (_, at) => ({ workspace: ids.workspace(`w${at}`), kind, name: `W${at}` }));

/** The answers the probe got, each render's. */
let answers: TargetNamesAnswer[] = [];

/** Asks for `workspaces` and `things` (each render a new array of them), keeping each answer. */
function Probe({
	workspaces,
	things,
}: {
	readonly workspaces: readonly WorkspaceId[];
	readonly things: readonly ThingId[];
}) {
	answers.push(useTargetNames({ workspaces: [...workspaces], things: [...things] }));
	return null;
}

/** The answer of the last render. */
const last = () => answers.at(-1)!;

describe("useTargetNames", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		answers = [];
	});

	it("names the places the person stands at and the things they are let in on, by id, none for the rest", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					ticks: "inert",
					children: [
						{ workspace: ids.workspace("mine"), kind, name: "Mine", ticks: [] },
						{ workspace: ids.workspace("hidden"), kind, name: "Hidden", ticks: "none" },
						{
							workspace: ids.workspace("p"),
							kind,
							name: "P",
							ticks: [],
							things: [
								{ thing: ids.thing("open"), kind: ids.kind("test.board"), name: "Open", ticks: ["read"] },
								{ thing: ids.thing("closed"), kind: ids.kind("test.board"), name: "Closed" },
							],
						},
					],
				},
			},
			context,
		);
		const workspaces = ["pi", "mine", "hidden", "missing"].map((id) => ids.workspace(id));
		const things = ["open", "closed", "missing"].map((id) => ids.thing(id));
		page.render(<Probe things={things} workspaces={workspaces} />);
		await waitFor(() => assert.equal(last().loading, false));
		assert.deepEqual(
			[...last().workspaces.values()]
				.map(({ workspace, name, present }) => `${workspace}=${name}:${present}`)
				.sort(),
			["mine=Mine:true", "pi=Pi:false"],
		);
		assert.deepEqual(
			[...last().things.values()].map(({ thing, workspace, name }) => `${thing}=${name}@${workspace}`),
			["open=Open@p"],
		);
		assert.deepEqual(page.errors, []);
	});

	it("holds a chunk per TARGET_NAMES_CHUNK ids: appended ids keep the earlier chunks, one answer while nothing changed", async () => {
		const tree = { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Pi", children: places(200) };
		page = await pageStandIns({ tree }, context);
		const first = Array.from({ length: 2 * TARGET_NAMES_CHUNK + 20 }, (_, at) => ids.workspace(`w${at}`));
		page.render(<Probe things={[]} workspaces={first} />);
		await waitFor(() => assert.equal(last().workspaces.size, first.length));
		const before = last();
		// Drawn again with a new array of the same ids: the same answer.
		page.render(<Probe things={[]} workspaces={[...first]} />);
		assert.equal(last(), before, "the same answer over the same ids");
		// A page more: its rows come, every earlier row keeps its object (its chunk's hold unchanged).
		const more = [
			...first,
			...Array.from({ length: TARGET_NAMES_CHUNK }, (_, at) => ids.workspace(`w${first.length + at}`)),
		];
		page.render(<Probe things={[]} workspaces={more} />);
		await waitFor(() => assert.equal(last().workspaces.size, more.length));
		for (const id of first.slice(0, 2 * TARGET_NAMES_CHUNK))
			assert.equal(last().workspaces.get(id), before.workspaces.get(id), `${id} kept`);
		// A reorder inside one chunk is the same chunk (sorted within): the same answer.
		const grown = last();
		page.render(<Probe things={[]} workspaces={[more[1]!, more[0]!, ...more.slice(2)]} />);
		assert.equal(last(), grown, "a reorder inside a chunk changes nothing");
		// Two ids swapped across the first two chunks: those two rebuilt, the later chunks' rows kept.
		const C = TARGET_NAMES_CHUNK;
		const swapped = more.map((id, at) => (at === 0 ? more[C]! : at === C ? more[0]! : id));
		page.render(<Probe things={[]} workspaces={swapped} />);
		await waitFor(() => assert.notEqual(last(), grown));
		await waitFor(() => assert.equal(last().workspaces.size, more.length));
		for (const id of more.slice(2 * C))
			assert.equal(last().workspaces.get(id), grown.workspaces.get(id), `${id} kept by a swap in other chunks`);
		// A rename: that row anew, the others kept.
		const renamedFrom = last();
		page.behavior.rename(ids.workspace("w7"), "Seven");
		await waitFor(() => assert.equal(last().workspaces.get(ids.workspace("w7"))?.name, "Seven"));
		const changed = more.filter((id) => last().workspaces.get(id) !== renamedFrom.workspaces.get(id));
		assert.deepEqual(changed, [ids.workspace("w7")]);
		assert.deepEqual(page.errors, []);
	});
});
