// The list of what sources report (`reported-list.ts`) on a page stand-in, drawn by a probe as rows: what the composer
// and Go to can't show with their own sources. A group shows what was found for the query before its stale items,
// which take only the room left; a source made anew with its key and component keeps what it told, while another
// component under its key starts with nothing, what the one before reported leaving at once; a source rendered again
// after it left starts over too, and what it was told through before reports to nobody, also when a report React
// replays around a transition is taken only after the source left and came back; a source's report in the commit
// that first renders it is taken; the groups that stay keep the
// order shown when another source is rendered no more; reports taken in one batch order the list from the list shown,
// never from an answer between them; only the current query's failures show, whatever stays of the last list.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { startTransition, useLayoutEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { type ListGroup, type ListItem, type ListReport, type ListSource, useReportedList } from "../reported-list.ts";

/** Each rendered source's reporter, as the probe's list gave it. */
type Reporters = Map<ListSource, (report: ListReport<ListItem>) => void>;

/** Two rows a group: a stale item has room only beside one item found. */
const LIMITS = { group: 2, step: 2 };

/** The component the cases' sources are rendered with (the probe draws none: its identity is what the list reads). */
const Search = () => null;

/** Another one: what a reload puts under a source's key. */
const SearchReloaded = () => null;

/**
 * A source that says it failed, why, in the commit that first renders it (a layout effect, as a search's): once, as a
 * page outside StrictMode runs the effect (its second run comes after the list's own effects, where nothing is new).
 */
function FailsAtOnce(props: {
	readonly query: string;
	readonly why: string;
	readonly report: (report: ListReport<ListItem>) => void;
}) {
	const { query, why, report } = props;
	const said = useRef(false);
	useLayoutEffect(() => {
		if (said.current) return;
		said.current = true;
		report({ query, items: [], done: true, error: why });
	}, [query, why, report]);
	return null;
}

/**
 * The list for `query` over `groups` as rows (`data-row`: its label, a stale one's ending in `*`) and failures
 * (`data-failed`: the group's key and why), `data-empty` while the list says the query has nothing to show and
 * `data-error` why a search for it failed; `reporters` gets each source's reporter, and the source `failing` (if any)
 * is rendered as one that fails at once, with its key as why.
 */
function Listed(props: {
	readonly query: string;
	readonly groups: readonly ListGroup<ListSource, string>[];
	readonly reporters: Reporters;
	readonly failing?: ListSource | undefined;
}) {
	const { query, groups, reporters, failing } = props;
	const asked = useMemo(() => ({ query }), [query]);
	const list = useReportedList<ListSource, { readonly query: string }, ListItem, string>(asked, groups, LIMITS);
	useLayoutEffect(() => {
		for (const source of list.sources) reporters.set(source, list.reporterOf(source));
	}, [list, reporters]);
	return (
		<ul data-empty={list.empty ? "" : undefined} data-error={list.error} data-list="">
			{(list.shown?.groups ?? []).flatMap((group) =>
				group.items.map((item, at) => (
					<li data-row={at < group.found ? item.label : `${item.label}*`} key={`${group.key} ${item.key}`} />
				)),
			)}
			{(list.shown?.errors ?? []).map((failed) => (
				<li data-failed={`${failed.key}: ${failed.error}`} key={failed.key} />
			))}
			{failing === undefined ? null : (
				<FailsAtOnce query={query} report={list.reporterOf(failing)} why={failing.key} />
			)}
		</ul>
	);
}

/** An item labelled `label`, keyed by it. */
const item = (label: string, score: number): ListItem => ({ key: label, label, score });

/** A group of one source, both keyed `key`. */
const groupOf = (source: ListSource): ListGroup<ListSource, string> => ({
	key: source.key,
	title: source.key,
	sources: [source],
});

/** The rows drawn, in order. */
const rows = () => Array.from(document.querySelectorAll<HTMLElement>("[data-row]"), (row) => row.dataset.row);

/** The failures drawn, in order. */
const failures = () =>
	Array.from(document.querySelectorAll<HTMLElement>("[data-failed]"), (failed) => failed.dataset.failed);

describe("the list of what sources report", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	/** Draws the list for `query` over `groups` (again: with these now); answers once their sources have reporters. */
	async function draw(
		query: string,
		groups: readonly ListGroup<ListSource, string>[],
		reporters: Reporters,
	): Promise<void> {
		page ??= await pageStandIns({ as: { person: ids.person("anna"), name: "Anna" } }, context);
		page.render(<Listed groups={groups} query={query} reporters={reporters} />);
		await waitFor(() =>
			assert.ok(
				groups.every((group) => group.sources.every((source) => reporters.has(source))),
				"the sources' reporters",
			),
		);
	}

	it("shows what was found for the query first, then the stale items in the room left", async () => {
		const quick = { key: "quick", component: Search };
		const slow = { key: "slow", component: Search };
		const groups = [{ key: "files", title: "Files", sources: [quick, slow] }];
		const reporters: Reporters = new Map();
		await draw("a", groups, reporters);
		reporters.get(quick)?.({ query: "a", items: [item("Quick", 10)], done: true });
		reporters.get(slow)?.({ query: "a", items: [item("Slow one", 90), item("Slow two", 80)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Slow one", "Slow two"], "by rank, two a group"));
		await draw("ab", groups, reporters);
		reporters.get(quick)?.({ query: "ab", items: [item("Quick", 10)], done: true });
		reporters.get(slow)?.({ query: "ab", items: [], done: false });
		await waitFor(() => assert.ok(rows().join().includes("Quick"), "the list answers ab"));
		assert.deepEqual(rows(), ["Quick", "Slow one*"], "what was found first, the stale in the room left");
	});

	it("keeps what a source told when it is made anew with its key and component", async () => {
		const plans = { key: "plans", component: Search };
		const reporters: Reporters = new Map();
		await draw("a", [groupOf(plans)], reporters);
		reporters.get(plans)?.({ query: "a", items: [item("Plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Plan"]));
		// The groups computed again (another language, a registry that changed elsewhere): the same source.
		const again = { key: "plans", component: Search };
		await draw("a", [groupOf(again)], reporters);
		assert.deepEqual(rows(), ["Plan"], "its answer stays, found for the query as before");
		reporters.get(again)?.({ query: "a", items: [item("Plan", 50), item("Plan two", 40)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Plan", "Plan two"], "and it reports on"));
	});

	it("drops what a source reported when another component takes its key, which starts with nothing", async () => {
		const old = { key: "plans", component: Search };
		const reporters: Reporters = new Map();
		await draw("a", [groupOf(old)], reporters);
		reporters.get(old)?.({ query: "a", items: [item("Old plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Old plan"]));
		const next = { key: "plans", component: SearchReloaded };
		await draw("a", [groupOf(next)], reporters);
		assert.deepEqual(rows(), [], "the gone source's row left with it, before the new one reported");
		reporters.get(next)?.({ query: "a", items: [], done: false });
		await waitFor(() => assert.ok(document.querySelector("[data-list][data-empty]") !== null, "nothing yet"));
		assert.deepEqual(rows(), [], "no stale row of the gone source's");
		reporters.get(next)?.({ query: "a", items: [item("New plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["New plan"]));
	});

	it("starts a source over when it is rendered again after it left; its old reporter reports to nobody", async () => {
		// `signal` stays rendered throughout: its report shows that the ones before it were taken.
		const signal = { key: "signal", component: Search };
		const first = { key: "plans /a", component: Search };
		const reporters: Reporters = new Map();
		await draw("a", [groupOf(first), groupOf(signal)], reporters);
		const retired = reporters.get(first);
		retired?.({ query: "a", items: [item("Old plan", 50)], done: true });
		reporters.get(signal)?.({ query: "a", items: [], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Old plan"]));
		// The conversation works elsewhere, then here again: the source of `/a` left and another one is rendered for it.
		await draw("a", [groupOf({ key: "plans /b", component: Search }), groupOf(signal)], reporters);
		const back = { key: "plans /a", component: Search };
		await draw("a", [groupOf(back), groupOf(signal)], reporters);
		assert.deepEqual(rows(), [], "what the source that left found stays away");
		reporters.get(back)?.({ query: "a", items: [item("New plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["New plan"]));
		retired?.({ query: "a", items: [item("Ghost plan", 50)], done: true });
		reporters.get(signal)?.({ query: "a", items: [item("Signal", 50)], done: true });
		await waitFor(() => assert.ok(rows().includes("Signal"), "the reports were taken"));
		assert.deepEqual(rows(), ["New plan", "Signal"], "the source that left reports to nobody");
	});

	it("starts a source over though a report queued before it left is replayed after it came back", async () => {
		const y = { key: "y", component: Search };
		const first = { key: "plans /a", component: Search };
		const reporters: Reporters = new Map();
		await draw("qq", [groupOf(first), groupOf(y)], reporters);
		const retired = reporters.get(first);
		retired?.({ query: "qq", items: [item("Old plan", 50)], done: true });
		reporters.get(y)?.({ query: "qq", items: [], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Old plan"]));
		// A transition's report waits in the list's queue while the source leaves and another is rendered for it, each
		// in a render of its own: React takes the report afterwards, from where it was queued. Its failure is the sign
		// that it was taken (the list itself waits for the new source's report).
		startTransition(() => reporters.get(y)?.({ query: "qq", items: [], done: true, error: "Y is down" }));
		const back = { key: "plans /a", component: Search };
		const drawn = (plans: ListSource) => (
			<Listed groups={[groupOf(plans), groupOf(y)]} query="qq" reporters={reporters} />
		);
		flushSync(() => page?.render(drawn({ key: "plans /b", component: Search })));
		flushSync(() => page?.render(drawn(back)));
		await waitFor(() =>
			assert.ok(document.querySelector('[data-list][data-error="Y is down"]') !== null, "the report replayed"),
		);
		assert.deepEqual(rows(), [], "what the source that left found stays away after the replay");
		reporters.get(back)?.({ query: "qq", items: [item("New plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["New plan"]));
		retired?.({ query: "qq", items: [item("Ghost plan", 50)], done: true });
		reporters.get(y)?.({ query: "qq", items: [item("Y one", 50)], done: true });
		await waitFor(() => assert.ok(rows().includes("Y one"), "the reports were taken"));
		assert.deepEqual(rows(), ["New plan", "Y one"], "the source that left reports to nobody");
	});

	it("takes a source's report made in the commit that first renders it", async () => {
		const plans = { key: "plans", component: Search };
		const reporters: Reporters = new Map();
		await draw("a", [groupOf(plans)], reporters);
		reporters.get(plans)?.({ query: "a", items: [item("Plan", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Plan"]));
		// Another source joins and reports from a layout effect of its first commit, before the list's own.
		const files = { key: "files", component: Search };
		flushSync(() =>
			page?.render(
				<Listed failing={files} groups={[groupOf(plans), groupOf(files)]} query="a" reporters={reporters} />,
			),
		);
		assert.ok(
			document.querySelector('[data-list][data-error="files"]') !== null,
			"its report in the commit that first held it is taken",
		);
		assert.deepEqual(failures(), ["files: files"], "and the list answers with it");
	});

	it("keeps the order shown when another source is rendered no more", async () => {
		const x = { key: "x", component: Search };
		const y = { key: "y", component: Search };
		const reporters: Reporters = new Map();
		const elsewhere = { key: "files /a", component: Search };
		await draw("qq", [groupOf(x), groupOf(y), groupOf(elsewhere)], reporters);
		reporters.get(x)?.({ query: "qq", items: [], done: false });
		reporters.get(y)?.({ query: "qq", items: [item("Y one", 50)], done: true });
		reporters.get(elsewhere)?.({ query: "qq", items: [], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Y one"]));
		reporters.get(x)?.({ query: "qq", items: [item("X one", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["Y one", "X one"], "X came late: below Y"));
		// The conversation works elsewhere: another source stands where one that found nothing stood.
		await draw("qq", [groupOf(x), groupOf(y), groupOf({ key: "files /b", component: Search })], reporters);
		assert.deepEqual(rows(), ["Y one", "X one"], "the order shown stays: what Enter picks is Y's still");
	});

	it("orders reports taken in one batch from the list shown, not from an answer between them", async () => {
		const x = { key: "x", component: Search };
		const y = { key: "y", component: Search };
		const reporters: Reporters = new Map();
		await draw("a", [groupOf(x), groupOf(y)], reporters);
		reporters.get(x)?.({ query: "a", items: [item("X one", 50)], done: true });
		reporters.get(y)?.({ query: "a", items: [item("Y one", 50)], done: true });
		await waitFor(() => assert.deepEqual(rows(), ["X one", "Y one"]));
		// Both before React renders again: nobody saw the list without X.
		reporters.get(x)?.({ query: "a", items: [], done: true });
		reporters.get(x)?.({ query: "a", items: [item("X two", 50)], done: true });
		await waitFor(() => assert.ok(rows().includes("X two"), "the batch rendered"));
		assert.deepEqual(rows(), ["X two", "Y one"], "X kept its place: what Enter picks is X's still");
	});

	it("shows only the current query's failures, whatever stays of the last list", async () => {
		const docs = { key: "docs", component: Search };
		const notes = { key: "notes", component: Search };
		const groups = [groupOf(docs), groupOf(notes)];
		const reporters: Reporters = new Map();
		await draw("do", groups, reporters);
		reporters.get(docs)?.({ query: "do", items: [item("Docs", 50)], done: true });
		reporters.get(notes)?.({ query: "do", items: [], done: true, error: "Notes are down" });
		await waitFor(() => assert.deepEqual(failures(), ["notes: Notes are down"]));
		await draw("dos", groups, reporters);
		reporters.get(docs)?.({ query: "dos", items: [], done: true, error: "Docs are down" });
		reporters.get(notes)?.({ query: "dos", items: [], done: false });
		await waitFor(() =>
			assert.ok(document.querySelector('[data-list][data-error="Docs are down"]') !== null, "dos reported"),
		);
		assert.deepEqual(failures(), ["docs: Docs are down"], "the earlier query's failure is gone");
		assert.deepEqual(rows(), ["Docs*"], "the last list's row stays, stale, while notes still search");
	});
});
