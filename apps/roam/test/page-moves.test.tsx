// What a page's hooks do to its history and how little they draw again, each through a component in a page: a navigation is a
// push, a redirect a replace, none where the page is already, also from an effect StrictMode replays; a sheet's open is one
// push and the person's Back closes it; a sheet whose component goes for good ends once, within the turn, in the order they
// went, its traverse back before a move asked in the same turn; a reader of a place's `info` draws nothing for the place's
// facts, one of its `activity` once for each; a Selection's row that goes, or comes, draws no other row again; and two
// agents' pickers on one screen search apart.
// roam-test: plugins test/plugins/hooks-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, redirect, useSelection, useSheet, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useAgentsPicker } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { memo, useEffect } from "react";
import { flushSync } from "react-dom";
import { Places } from "./plugins/hooks-probe/contract.ts";
import { BY, back, here, worldPage } from "./world-page.tsx";

const HOME = "/w/pi";
const SHOP = "/w/pi/webshop";

/** A component whose sheet opens at its mount (as a dialog's does), `ended` told `name` once it ends. */
function MountedSheet({ name, ended }: { readonly name: string; readonly ended: string[] }) {
	const sheet = useSheet();
	const { open } = sheet;
	useEffect(() => open("sheet", { ended: () => ended.push(name) }), [open, name, ended]);
	return sheet.isOpen("sheet") ? <p>{`${name} open`}</p> : null;
}

/** The kinds of the page's moves since `from`. */
const kinds = (page: ComponentPage, from: number) => page.moves.slice(from).map(({ kind }) => kind);

describe("a page's moves", () => {
	it("are a push for a navigation, a replace for a redirect; Back lands on the entry before", async () => {
		const page = await componentPage({ builtIns: [], address: HOME });
		navigate(SHOP);
		redirect(`${SHOP}?app=pi.coding.app`);
		assert.deepEqual(page.moves.slice(-2), [
			{ kind: "push", to: SHOP },
			{ kind: "replace", to: `${SHOP}?app=pi.coding.app` },
		]);
		assert.equal(here(), `${SHOP}?app=pi.coding.app`);
		await back();
		assert.equal(location.pathname, HOME);
	});

	it("are none for a redirect to where the page is: an effect correcting the address, replayed, writes once", async () => {
		const page = await componentPage({ builtIns: [], address: HOME });
		const before = page.moves.length;
		let effects = 0;
		function Corrects() {
			useEffect(() => {
				effects++;
				redirect(SHOP);
			}, []);
			return <p>corrects</p>;
		}
		page.render(<Corrects />);
		await waitFor(() => assert.equal(effects, 2, "replayed"));
		assert.equal(location.pathname, SHOP);
		redirect(SHOP);
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: SHOP }], "the correction written once");
	});

	it("are one push for a sheet's open, and the person's Back closes it", async () => {
		const page = await componentPage({ builtIns: [], address: HOME });
		function Sheeted() {
			const sheet = useSheet();
			return (
				<>
					<button type="button" onClick={() => sheet.open("help")}>
						Help
					</button>
					{sheet.isOpen("help") ? <p>the help sheet</p> : null}
				</>
			);
		}
		page.render(<Sheeted />);
		const button = await page.screen.findByText("Help");
		const before = page.moves.length;
		await page.user.click(button);
		await page.screen.findByText("the help sheet");
		assert.deepEqual(kinds(page, before), ["push"]);
		await back();
		await waitFor(() => assert.ok(page.screen.queryByText("the help sheet") === null));
	});
});

describe("a sheet whose component goes", () => {
	it("opened at its mount, stays through StrictMode's replay: one push; gone for good, one traverse back", async () => {
		const page = await componentPage({ builtIns: [], address: HOME });
		const ended: string[] = [];
		const before = page.moves.length;
		page.render(<MountedSheet ended={ended} name="a" />);
		await page.screen.findByText("a open");
		assert.deepEqual(ended, [], "the replay ended nothing");
		assert.deepEqual(kinds(page, before), ["push"], "one push");
		flushSync(() => page.render(<p>gone</p>));
		// Released within the turn, no timer.
		await Promise.resolve();
		assert.deepEqual(ended, ["a"], "told once, within the turn");
		await waitFor(() => assert.deepEqual(kinds(page, before), ["push", "traverse"]));
		assert.deepEqual(ended, ["a"]);
	});

	it("with others in one turn, ends in the order they went", async () => {
		const page = await componentPage({ builtIns: [], address: HOME });
		const ended: string[] = [];
		page.render([<MountedSheet ended={ended} key="a" name="a" />]);
		await page.screen.findByText("a open");
		const before = page.moves.length;
		// b's sheet opens above a's, b's component before a's: b goes first.
		page.render([<MountedSheet ended={ended} key="b" name="b" />, <MountedSheet ended={ended} key="a" name="a" />]);
		await page.screen.findByText("b open");
		flushSync(() => page.render(<p>gone</p>));
		await waitFor(() => assert.deepEqual(kinds(page, before), ["traverse"]));
		assert.deepEqual(ended, ["b", "a"], "released in the order they went");
	});

	for (const move of ["navigate", "redirect"] as const)
		it(`before a ${move} in the same turn, closes first: its traverse back, then the move`, async () => {
			const page = await componentPage({ builtIns: [], address: HOME });
			const ended: string[] = [];
			page.render(<MountedSheet ended={ended} name="a" />);
			await page.screen.findByText("a open");
			const before = page.moves.length;
			flushSync(() => page.render(<p>gone</p>));
			(move === "navigate" ? navigate : redirect)(SHOP);
			const wanted = ["traverse", move === "navigate" ? "push" : "replace"];
			await waitFor(() => assert.deepEqual(kinds(page, before), wanted, "the traverse back, then the move"));
			assert.equal(location.pathname, SHOP);
			assert.deepEqual(ended, ["a"]);
		});
});

const INFO = ["info"] as const;
const ACTIVITY = ["activity"] as const;

/** A place's name (`info` alone). */
function PlaceName({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	return <p>{held.kind === "ready" ? held.held.data.info.name : held.kind}</p>;
}

/** A place's row facts (`activity` alone): what it asks of its viewers, and when it was last touched. */
function PlaceFacts({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, ACTIVITY);
	if (held.kind !== "ready") return <p>{held.kind}</p>;
	const { attention, touchedAt } = held.held.data.activity;
	return <p data-facts="">{`${attention} at ${touchedAt}`}</p>;
}

describe("what a change draws again", () => {
	it("is nothing for a reader of a place's `info` as its facts change, once each for a reader of its `activity`", async () => {
		const page = await componentPage({ builtIns: [] });
		const { team: row, things } = page;
		page.render(
			<>
				<PlaceName workspace={row} />
				<PlaceFacts workspace={row} />
			</>,
		);
		await page.screen.findByText("Team");
		const made = Number((await page.screen.findByText(/^none at \d+$/)).textContent!.slice("none at ".length));
		await page.loaded();
		page.rendered("PlaceName");
		page.rendered("PlaceFacts");
		const facts = { row, kind: Place.name };
		await things.setFacts({ ...facts, attention: "working" });
		await page.screen.findByText(`working at ${made}`);
		await things.setFacts({ ...facts, touchedAt: ids.epochMs(made + 1000) });
		await page.screen.findByText(`working at ${made + 1000}`);
		await things.setFacts({ ...facts, attention: "needs-you" });
		await page.screen.findByText(`needs-you at ${made + 1000}`);
		assert.deepEqual([page.rendered("PlaceName").length, page.rendered("PlaceFacts").length], [0, 3]);
	});

	it("is no facts at all of a place on the person's way to theirs", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<PlaceFacts workspace={page.pi} />);
		await page.screen.findByText("unavailable");
	});

	it("is no other row of a Selection as one goes, and the new one alone as one comes", async () => {
		const { page, a, b } = await worldPage({ builtIns: [] }, async ({ place }) => ({
			a: await place("a"),
			b: await place("b"),
		}));
		const Item = memo(function Item({ row }: { readonly row: SelectionRow }) {
			return <span>{row.name}</span>;
		});
		function Rows() {
			const rows = useSelection(Places, { workspace: page.team });
			if (rows.kind !== "ready") return null;
			return (
				<>
					<p>{rows.rows.length}</p>
					{rows.rows.map((row) => (
						<Item key={row.row} row={row} />
					))}
				</>
			);
		}
		page.render(<Rows />);
		await page.screen.findByText("2");
		assert.deepEqual([...page.rendered("Item")].sort(), [a, b].sort());
		await page.things.removeWorkspace({ workspace: a });
		await page.screen.findByText("1");
		assert.deepEqual(page.rendered("Item"), []);
		const c = await page.things.makeWorkspace({
			kind: Place.name,
			workspace: page.team,
			name: "c",
			input: {},
			by: BY,
		});
		await page.screen.findByText("2");
		assert.deepEqual(page.rendered("Item"), [c]);
	});
});

describe("two agents' pickers on one screen", () => {
	it("search apart, each showing its own query's rows", async () => {
		const { page, team, other } = await worldPage({ as: "owner", builtIns: [] }, async ({ pi, team, place }) => {
			await place("Alpha", team, SessionWorkspace);
			await place("Bravo", team, SessionWorkspace);
			return { team, other: await place("Other", pi) };
		});
		function Agents({ at, query }: { readonly at: WorkspaceId; readonly query: string }) {
			const agents = useAgentsPicker(at, { query });
			return <p data-agents={at}>{agents.kind === "ready" ? agents.rows.map(({ name }) => name).join() : ""}</p>;
		}
		const shows = (at: WorkspaceId, names: string) =>
			waitFor(() =>
				assert.equal(
					document.querySelector(`[data-agents="${at}"]`)?.textContent,
					names,
					at === team ? "the first picker's own query" : "the second's",
				),
			);
		const search = (here: string, there: string) =>
			page.render(
				<>
					<Agents at={team} query={here} />
					<Agents at={other} query={there} />
				</>,
			);
		search("al", "br");
		await shows(team, "Alpha");
		await shows(other, "Bravo");
		for (const query of ["a", "alp", "b", "bra"]) {
			search(query, "br");
			await shows(team, query[0] === "a" ? "Alpha" : "Bravo");
			assert.equal(document.querySelector(`[data-agents="${other}"]`)?.textContent, "Bravo", "the other's own");
		}
	});
});
