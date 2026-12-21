// The page's holds as a component reads them (`useHeld`, `useThing`: `src/api/v1/web/held.ts`, `access.ts`), on page
// stand-ins: a read member with no value yet loads (never a failure per read), then the hold is ready with it; an
// unavailable hold keeps its identity over re-renders; a denial drops the data (no `held` while unavailable); a grant
// withdrawn reaches a `memo` child given `held.can`, while a tick still granted keeps its snapshot. A list of holds
// (`useHeldEach`) naming the same params twice takes the reference once and gives it back at the unmount, so it lingers
// and drains; one that changes gives back only the keys that leave, so the kept ones keep their reference past the
// linger's cap; StrictMode's replayed mount takes each reference once (the store keeps its cap at the turn's end); an
// unmount gives every take back at once (a drain right after it finds them), in the order readers left; a reader moved
// under another host never shows the first host's reference; a refusal is attempted anew by a reader after an empty
// commit. A reference keeps a `Held` per read set its readers read now, one per set in any order, none for a render
// that never commits; a hook call keeps its answer while it is the same, across its subscription and its watch made
// anew (a source loaded or gone, the language changed) beside a second reader, and keeps no value moved past or entry
// gone, nor any reference an update React abandoned tried. Each case ends with the page's errors empty: an answer made
// anew per snapshot would loop React ("Maximum update depth exceeded").

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { HostProvider } from "@earendil-works/chord/react";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	EpochMs,
	editor,
	epochNow,
	type FollowAttachment,
	type FollowObserver,
	int,
	type ListHandle,
	listOf,
	method,
	obj,
	ordered,
	participant,
	plugin,
	Server,
	type Static,
	str,
	TargetNames,
	Translations,
	viewer,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { type Hold, useHeld, useHeldEach, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { memo, StrictMode, Suspense, startTransition, useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { readSetOf, readSetsKept } from "../src/api/v1/web/access.ts";
import { HELD_LINGER_CAP, heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { TARGET_NAMES_TEXT } from "../src/things/target-names.ts";
import { collected } from "./until.ts";

/** An entry of a journal: its id, its text, when it was written (unique in its journal). */
const Entry = obj({ entry: str(), text: str(), writtenAt: EpochMs });

/** An entry of a journal (see `Entry`). */
type Entry = Static<typeof Entry>;

/**
 * A thing kind with a paged list a reader follows (`list`, loaded by `more`) beside a plain state member (`order`):
 * Read gives both, Write includes Read and adds an entry.
 */
const Journal = plugin("test").thing("journal", {
	version: 1,
	make: { atLeast: editor },
	state: { order: str(), list: listOf(Entry) },
	methods: { more: method(), add: method(obj({ text: str() })) },
	ticks: {
		read: {
			label: { namespace: "test", key: "read", params: [] },
			gives: ["order", "list", "more"],
			atLeast: viewer,
		},
		write: { label: { namespace: "test", key: "write", params: [] }, gives: ["read", "add"], atLeast: participant },
	},
});

const pi = ids.workspace("pi");
const journal = ids.thing("plans", Journal);

/** The journal's entries, the newest first. */
const EntryOrder = ordered(Entry, { key: ["entry"], order: ["writtenAt", "entry"], direction: "desc" });

/** Read sets of the journal, two of them one set in two orders. */
const SETS = [["list"], ["order"], ["list", "order"], ["order", "list"]] as const;

/** What the probe reads of the journal: its list, a followed member. */
const LIST = ["list"] as const;

/** The journal's hold as the probe reads it. */
type JournalHold = Hold<typeof Journal.contract, typeof LIST>;

/** Every answer the probe got, in order, the renders of its `memo` child, and each render's Read snapshot. */
const seen = { answers: [] as JournalHold[], writes: [] as boolean[], reads: [] as unknown[] };

/** The journal held reading its list; a bump re-renders it with nothing changed. */
function Probe() {
	const hold = useThing(Journal, pi, journal, LIST);
	const [bumps, setBumps] = useState(0);
	seen.answers.push(hold);
	if (hold.kind === "ready") seen.reads.push(hold.held.can.read);
	return (
		<section data-kind={hold.kind} data-rows={hold.kind === "ready" ? hold.held.data.list.rows.length : ""}>
			<button type="button" onClick={() => setBumps(bumps + 1)}>
				bump {bumps}
			</button>
			<Writes can={hold.kind === "ready" ? hold.held.can : undefined} />
		</section>
	);
}

/** A `memo` child given the hold's `can`: whether Write is there, each render recorded. */
const Writes = memo(function Writes({ can }: { readonly can: { readonly write?: object } | undefined }) {
	seen.writes.push(can?.write !== undefined);
	return <p data-write={String(can?.write !== undefined)} />;
});

/** The journal's section. */
function shown(): HTMLElement {
	return document.querySelector("section")!;
}

describe("a hold as a component reads it", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		seen.answers = [];
		seen.writes = [];
		seen.reads = [];
		const entries = standInRows("entries", EntryOrder, [
			{ entry: "e1", text: "one", writtenAt: epochNow() as EpochMs },
		]);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: journal, kind: Journal.name, name: "Plans", ticks: ["read", "write"] }],
				},
				serve: [
					entries,
					standIn(Journal, ({ self, answer }) => {
						let loaded: ListHandle<Entry> | undefined;
						return {
							order: () => constant("newest"),
							list: () => {
								loaded = entries.list(self, "list", { first: 50 });
								return loaded.value;
							},
							more: (ctx) => loaded!.more(ctx),
							add: (args, ctx) => answer("add", args, ctx),
						};
					}),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("a read member with no value yet loads, then the hold is ready with it", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown().dataset.rows, "1"));
		assert.deepEqual(
			seen.answers.filter((answer) => answer.kind === "failed"),
			[],
			"no read of a member without its value is a failure",
		);
		assert.deepEqual(page.errors, []);
	});

	it("an unavailable hold keeps its identity, and drops the data", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown().dataset.kind, "ready"));
		page.behavior.setTicks(journal, []);
		await waitFor(() => assert.equal(shown().dataset.kind, "unavailable"));
		assert.equal(shown().dataset.rows, "", "nothing of the list shows once unavailable");
		const before = seen.answers.at(-1);
		for (let bump = 1; bump <= 3; bump++) {
			await page.user.click(page.screen.getByText(/^bump/));
			await waitFor(() => assert.ok(page.screen.queryByText(`bump ${bump}`) !== null));
		}
		const after = seen.answers.slice(seen.answers.indexOf(before!));
		assert.ok(
			after.every((answer) => answer === before),
			"every render after it got the same unavailable answer",
		);
		assert.deepEqual(page.errors, []);
	});

	// Page audit round 2 (base-web P2): read sets were keyed by their names joined (`[]` and `[""]` alike) and every one
	// a reference was ever read with kept its `Held` for the reference's life.
	it("keeps a reference's `Held` per live read set only: two orders of one set share one, a set left goes", async () => {
		function Reader({ read }: { readonly read: (typeof SETS)[number] }) {
			const hold = useThing(Journal, pi, journal, read);
			// Every member read is used.
			if (hold.kind === "ready") Object.values(hold.held.data);
			return <p data-reader={hold.kind} data-read={read.join()} />;
		}
		const ref = () => heldStoreOf(page.host).peek(Journal.contract, paramsKey({ workspace: pi, thing: journal }))!;
		for (let round = 0; round < 25; round++)
			for (const read of SETS) {
				page.render(<Reader read={read} />);
				await waitFor(() =>
					assert.ok(document.querySelector(`[data-reader="ready"][data-read="${read.join()}"]`), read.join()),
				);
			}
		// The last reader's left read sets went a microtask after it left them.
		await waitFor(() => assert.equal(readSetsKept(ref()), 1, "one read set kept: the one read now"));
		assert.deepEqual(readSetOf(["order", "list", "list"]), readSetOf(["list", "order"]), "one set, any order");
		assert.notEqual(readSetOf([]).key, readSetOf([""]).key, "no read set shares another's key");
		assert.deepEqual(page.errors, []);
	});

	it("a grant withdrawn reaches a memo child given held.can", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(document.querySelector("[data-write]")?.getAttribute("data-write"), "true"));
		page.behavior.setTicks(journal, ["read"]);
		await waitFor(() => assert.equal(document.querySelector("[data-write]")?.getAttribute("data-write"), "false"));
		assert.equal(shown().dataset.kind, "ready", "Read still reads the list");
		const reads = new Set(seen.reads);
		assert.equal(reads.size, 1, "Read's snapshot stays the same object while Read stays granted");
		assert.deepEqual(page.errors, []);
	});
});

/** Seven members of one contract: a reader's read set any subset of them. */
const MEMBERS = Array.from({ length: 7 }, (_, at) => `n${at}`);

/** A contract of `MEMBERS`, each a constant. */
const Many = plugin("test").remote("many", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: Object.fromEntries(MEMBERS.map((name) => [name, int()])),
});

/** A promise that never settles: what a suspended render waits on. */
const STALLED = new Promise<never>(() => {});

// M3 review (Astra must 1): a reader's render made its read set's slot in the reference's map before it subscribed, so
// a render React abandoned (it suspended, never committed) left a slot no reader would ever drop.
describe("a reference's read sets, renders abandoned", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns(
			{
				serve: [
					{
						serve: (host) =>
							host.serve(Many, () => Object.fromEntries(MEMBERS.map((name, at) => [name, constant(at)])), {
								admit: () => constant(allow({})),
							}),
					},
				],
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	it("keeps no read set for a render that never commits; a committed reader's stays", async () => {
		let tried = 0;
		let committed = 0;
		function Holder() {
			const hold = useHeld(Many, {}, NO_MEMBERS);
			return <p>{hold.kind}</p>;
		}
		function Suspended({ read }: { readonly read: readonly string[] }) {
			const hold = useHeld(Many, {}, read);
			useEffect(() => {
				committed++;
			}, []);
			if (hold.kind !== "ready") return null;
			tried++;
			Object.values(hold.held.data);
			throw STALLED;
		}
		const show = (mask: number) =>
			page.render(
				<>
					<Holder />
					{mask === 0 ? null : (
						<Suspense fallback={<p>waiting</p>} key={mask}>
							<Suspended read={MEMBERS.filter((_, at) => mask & (1 << at))} />
						</Suspense>
					)}
				</>,
			);
		show(0);
		await page.screen.findByText("ready");
		const ref = heldStoreOf(page.host).peek(Many, paramsKey({}))!;
		// Its subscription (after its commit) keeps its read set.
		await waitFor(() => assert.equal(readSetsKept(ref), 1, "the committed reader's read set"));
		for (let mask = 1; mask <= 100; mask++) flushSync(() => show(mask));
		flushSync(() => show(0));
		await new Promise((resolve) => setImmediate(resolve));
		assert.ok(tried >= 100, `every abandoned render read its answer (${tried})`);
		assert.equal(committed, 0, "none of them committed");
		assert.equal(readSetsKept(ref), 1, "the abandoned renders' read sets kept");
	});

	it("keeps a reader's first answer across its subscription: the same `held` before and after", async () => {
		const helds = new Set<unknown>();
		function Holder() {
			const hold = useHeld(Many, {}, NO_MEMBERS);
			return <p>{hold.kind}</p>;
		}
		function Reader() {
			const hold = useHeld(Many, {}, ONE_MEMBER);
			if (hold.kind === "ready") {
				Object.values(hold.held.data);
				helds.add(hold.held.data);
			}
			return <p>{hold.kind === "ready" ? "read" : hold.kind}</p>;
		}
		page.render(<Holder />);
		await page.screen.findByText("ready");
		// The reference is live: the reader's first render is ready, before it subscribed.
		page.render(
			<>
				<Holder />
				<Reader />
			</>,
		);
		await page.screen.findByText("read");
		const ref = heldStoreOf(page.host).peek(Many, paramsKey({}))!;
		await waitFor(() => assert.equal(readSetsKept(ref), 2, "both readers subscribed"));
		assert.equal(helds.size, 1, "the reader's answer, the same across its subscription");
	});
});

/** A contract of one member, a row whose `n` the test sets. */
const Moving = plugin("test").remote("moving", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { row: obj({ n: int() }) },
});

/** A read of the row. */
const ROW = ["row"] as const;

// M3 recheck (Astra): a reader's own `Held` made before it subscribed was handed on as the shared one, so a second
// reader of the same new read set changed its answer at its own subscription, and the first value stayed reachable
// from the reader's memo after the values moved on.
describe("a reference's read sets, readers new together and values moving on", () => {
	let page: PageStandIns;
	let row: ReturnType<typeof standInValue<{ n: number }>>;
	beforeEach(async () => {
		const value = standInValue({ n: 1 });
		row = value;
		page = await pageStandIns(
			{
				serve: [
					{
						serve: (host) =>
							host.serve(Moving, (_params, _principal, _admitted, self) => ({ row: value.watch(self) }), {
								admit: () => constant(allow({})),
							}),
					},
				],
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	/** Holds the reference with no read, so it is live before the readers come. */
	function Anchor() {
		const hold = useHeld(Moving, {}, NO_MEMBERS);
		return <p>anchor {hold.kind}</p>;
	}

	it("keeps each of two readers' answer across their subscriptions when they mount together", async () => {
		const answers = [new Set<unknown>(), new Set<unknown>()];
		function Reader({ at }: { readonly at: 0 | 1 }) {
			const hold = useHeld(Moving, {}, ROW);
			useLayoutEffect(() => {
				if (hold.kind === "ready") answers[at]!.add(hold);
			}, [hold, at]);
			return <p>{`${at}:${hold.kind === "ready" ? hold.held.data.row.n : hold.kind}`}</p>;
		}
		const show = (readers: boolean, phase: number) =>
			page.render(
				<>
					<Anchor />
					{readers ? (
						<>
							<Reader at={0} />
							<Reader at={1} />
						</>
					) : null}
					<p>phase {phase}</p>
				</>,
			);
		show(false, 0);
		await page.screen.findByText("anchor ready");
		flushSync(() => show(true, 1));
		await page.screen.findByText("1:1");
		const ref = heldStoreOf(page.host).peek(Moving, paramsKey({}))!;
		await waitFor(() => assert.equal(readSetsKept(ref), 2, "the anchor's read set and the readers'"));
		flushSync(() => show(true, 2));
		await page.screen.findByText("phase 2");
		assert.deepEqual(
			answers.map((each) => each.size),
			[1, 1],
			"each reader's one answer, the same across its subscription",
		);
	});

	it("keeps no value the readers moved past while they stay subscribed", async () => {
		let first: WeakRef<object>[] = [];
		let second: WeakRef<object>[] = [];
		function Reader({ id }: { readonly id: string }) {
			const hold = useHeld(Moving, {}, ROW);
			useLayoutEffect(() => {
				if (hold.kind !== "ready" || id !== "A") return;
				const kept = [new WeakRef(hold.held.data), new WeakRef(hold.held.data.row)];
				if (hold.held.data.row.n === 1) first = kept;
				if (hold.held.data.row.n === 2) second = kept;
			}, [hold, id]);
			return <p>{`${id}:${hold.kind === "ready" ? hold.held.data.row.n : hold.kind}`}</p>;
		}
		const show = (b: boolean) =>
			page.render(
				<>
					<Anchor />
					{b ? <Reader id="B" key="b" /> : null}
					<Reader id="A" key="a" />
				</>,
			);
		show(false);
		await page.screen.findByText("A:1");
		const ref = heldStoreOf(page.host).peek(Moving, paramsKey({}))!;
		await waitFor(() => assert.equal(readSetsKept(ref), 2, "both read sets subscribed"));
		row.set({ n: 2 });
		await page.screen.findByText("A:2");
		// B joins before A in the tree: from now on B makes each new `Held` and A takes the shared one.
		show(true);
		await page.screen.findByText("B:2");
		for (let n = 3; n < 6; n++) {
			row.set({ n });
			await page.screen.findByText(`A:${n}`);
			await page.screen.findByText(`B:${n}`);
		}
		assert.equal(await collected([...first, ...second]), true, "the values of 1 and 2, moved past, collected");
	});
});

/** A read of no member. */
const NO_MEMBERS = [] as const;

/** A read of one member. */
const ONE_MEMBER = ["n0"] as const;

/** A source of the journal's entries whose first attach fails: its list's first run fails, its retry heals it. */
const FailingEntries = plugin("test").local("failing-entries", {
	version: 1,
	params: {},
	members: { rows: EntryOrder },
});

/** What the journal's name member reads. */
const NAME = ["name"] as const;

/** The journal held reading its name only, as text. */
function NameText() {
	const hold = useThing(Journal, pi, journal, NAME);
	return <p>{hold.kind === "ready" ? `named ${hold.held.data.name}` : hold.kind}</p>;
}

/** The journal's list as text: the hold's kind, and the entries' texts once ready. */
function ListText() {
	const hold = useThing(Journal, pi, journal, LIST);
	return (
		<p>{hold.kind === "ready" ? `ready ${hold.held.data.list.rows.map((row) => row.text).join(",")}` : hold.kind}</p>
	);
}

// ERNDL-1797: a list whose first run failed made Chord's watch reject, and the hold never heard of the list again: it
// stayed "failed" after the list healed, and missed every change after.
describe("a held list whose first run fails", () => {
	let page: PageStandIns;
	let attaches = 0;
	let observer: FollowObserver<unknown> | undefined;
	const entry = (id: string, text: string): Entry => ({ entry: id, text, writtenAt: 1 as EpochMs });

	beforeEach(async () => {
		attaches = 0;
		observer = undefined;
		const attach = async (given: FollowObserver<unknown>): Promise<FollowAttachment<Entry[]>> => {
			attaches++;
			if (attaches === 1) throw new Error("the entries are down");
			observer = given;
			return { value: [entry("e1", "one")], detach: () => {} };
		};
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: journal, kind: Journal.name, name: "Plans", ticks: ["read", "write"] }],
				},
				serve: [
					{ serve: (host) => host.serve(FailingEntries, (_params, self) => ({ rows: self.ordered(attach) })) },
					standIn(Journal, ({ self, answer }) => {
						const loaded = self.list("list", self.get(FailingEntries, {}).rows, { first: 50 });
						return {
							order: () => constant("newest"),
							list: () => loaded.value,
							more: (ctx) => loaded.more(ctx),
							add: (args, ctx) => answer("add", args, ctx),
						};
					}),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	// The audit's trace: the journal is held and live (a reader of none of its lists), then a reader of its list comes,
	// which follows the list from then on: the list's first run fails on a live reference.
	it("shows the list once its retry heals it, and every change after", async () => {
		page.render(<NameText />);
		await waitFor(() => assert.ok(document.body.textContent === "named Plans"));
		page.render(
			<>
				<NameText />
				<ListText />
			</>,
		);
		await waitFor(() => assert.ok(attaches === 1 && document.body.textContent === "named Plansfailed"));
		// The source attaches again after its backoff (1 s): the hold hears of the healed list.
		await waitFor(() => assert.ok(document.body.textContent === "named Plansready one"), { timeout: 5_000 });
		assert.ok(attaches === 2);
		const rows = [entry("e2", "two"), entry("e1", "one")];
		observer!.advance({ kind: "value", value: rows, ops: [["p", [], 0, 0, [rows[0]!]]], retired: false }, context);
		await waitFor(() => assert.ok(document.body.textContent === "named Plansready two,one"));
		// The page's only error is the failed attach, reported once.
		assert.ok(page.errors.length === 1 && (page.errors[0] as { kind?: string }).kind === "follow_failed");
	});
});

/** A contract whose holding counts (a session's presence's kind): its page references never linger. */
const Counted = plugin("test").remote(
	"counted",
	{ version: 1, params: {}, hostAddress: () => Server(), admission: obj({}), state: { n: int() } },
	{ linger: false },
);

/** The same contract lingering as any. */
const Kept = plugin("test").remote("kept", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { n: int() },
});

/** Holds `Counted` and `Kept`, reading nothing. */
function Both() {
	const counted = useHeld(Counted, {}, NO_READ);
	const kept = useHeld(Kept, {}, NO_READ);
	return <p>{`${counted.kind},${kept.kind}`}</p>;
}

// Page audit round 2, §5.9 M3 (sessions-subagents-1 M3): a session's presence lingered 30 s after its view went, the
// reader still counted as here.
describe("a contract declared `linger: false`", () => {
	let page: PageStandIns;
	/** How many references to `Counted` the server made. */
	let made = 0;
	beforeEach(async () => {
		made = 0;
		const serve = (Type: typeof Counted | typeof Kept) => ({
			serve: (host: Parameters<NonNullable<Parameters<typeof pageStandIns>[0]["serve"]>[number]["serve"]>[0]) =>
				host.serve(
					Type,
					() => {
						if (Type === Counted) made += 1;
						return { n: constant(1) };
					},
					{ admit: () => constant(allow({})) },
				),
		});
		page = await pageStandIns({ serve: [serve(Counted), serve(Kept)] }, context);
	});
	afterEach(() => page.close(context));

	it("is given back at the turn's end once no component uses it; another contract lingers", async () => {
		page.render(
			<StrictMode>
				<Both />
			</StrictMode>,
		);
		const store = heldStoreOf(page.host);
		// The other contract's reference ready: the replayed mount's turn is long over, the counted one still held.
		await page.screen.findByText(/,ready$/);
		assert.notEqual(store.peek(Counted, paramsKey({})), undefined, "the replayed mount kept the counted reference");
		await page.screen.findByText("ready,ready");
		assert.equal(made, 1, "StrictMode's replayed mount took the reference again, not anew");
		page.render(<p>elsewhere</p>);
		await page.screen.findByText("elsewhere");
		// The unmount's gives are in once the other contract's reference lingers; the counted one went at that turn's
		// end (a lingering one would stay 30 s).
		await waitFor(() => assert.ok(store.lingering > 0, "the other one lingers"));
		assert.equal(store.peek(Counted, paramsKey({})), undefined, "the counted reference given back");
		assert.notEqual(store.peek(Kept, paramsKey({})), undefined, "the other one kept");
		page.render(<Both />);
		await page.screen.findByText("ready,ready");
		assert.equal(made, 2, "a return asks anew");
		assert.deepEqual(page.errors, []);
	});
});

/** Pi with one place, A, for the list of holds. */
const place = ids.workspace("place-a");

/** Holds each of `places`' `Workspace`, the kinds shown. */
function Places({ places }: { readonly places: readonly WorkspaceId[] }) {
	const holds = useHeldEach(
		Workspace,
		places.map((workspace) => ({ workspace })),
		NO_READ,
	);
	return <p>{holds.map((hold) => hold.kind).join(",")}</p>;
}

/** A hold reading no member. */
const NO_READ = [] as const;

describe("a list of holds", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [{ workspace: place, kind: ids.kind("pi.coding.project"), name: "A" }],
				},
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	// Astra, ERNDL-1744 review round 1: two takes for one params kept one give, so the other user never left.
	it("naming the same params twice takes the reference once and gives it back at the unmount", async () => {
		page.render(<Places places={[place, place]} />);
		await page.screen.findByText("ready,ready");
		const store = heldStoreOf(page.host);
		const key = paramsKey({ workspace: place });
		const ref = store.peek(Workspace, key);
		assert.ok(ref !== undefined);
		page.render(<p>gone</p>);
		await page.screen.findByText("gone");
		// Unused, it lingers; drained, it is released: no user is left over.
		await waitFor(() => assert.equal(store.lingering > 0, true));
		store.drain();
		assert.equal(store.peek(Workspace, key), undefined, "no take outlives its component");
		assert.deepEqual(page.errors, []);
	});
});

describe("a list of holds that changes", () => {
	/** Places right below Pi, more than the linger's cap. */
	const many = Array.from({ length: HELD_LINGER_CAP + 8 }, (_, at) => ids.workspace(`p${at}`));
	/** How many places a list over the cap shows: three more than the cap. */
	const OVER = HELD_LINGER_CAP + 3;
	/** `count` places' "ready", as a list shows them. */
	const readies = (count: number) => Array.from({ length: count }, () => "ready").join(",");
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: many.map((workspace) => ({ workspace, kind: ids.kind("pi.coding.project"), name: workspace })),
				},
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	// Giving back the whole list and taking it again at each params change released, past the linger's cap, the oldest
	// references still in use.
	it("gives back only the keys that leave: the kept ones keep their reference, past the linger's cap too", async () => {
		const store = heldStoreOf(page.host);
		const refOf = (workspace: WorkspaceId) => store.peek(Workspace, paramsKey({ workspace }));
		page.render(<Places places={many.slice(0, OVER)} />);
		await page.screen.findByText(readies(OVER));
		const before = many.slice(0, OVER).map(refOf);
		// One more, and five gone: the others keep their reference, none of them lingers.
		page.render(<Places places={[...many.slice(5, OVER), many[OVER]!]} />);
		await page.screen.findByText(readies(OVER - 4));
		for (const [at, workspace] of many.entries())
			if (at >= 5 && at < OVER) assert.equal(refOf(workspace), before[at], `${workspace} kept`);
		assert.equal(store.lingering, 5, "only the five that left linger");
		page.render(<p>gone</p>);
		await page.screen.findByText("gone");
		await waitFor(() =>
			assert.equal(
				store.lingering,
				HELD_LINGER_CAP,
				"every take given back at the unmount (the cap's worth lingers)",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	// A page's close unmounts, then drains: every take is given back by the unmount itself, so the drain finds them.
	it("gives every take back at the unmount itself: a drain right after it leaves nothing lingering", async () => {
		const store = heldStoreOf(page.host);
		const shown = many.slice(0, 3);
		page.render(<Places places={shown} />);
		await page.screen.findByText("ready,ready,ready");
		flushSync(() => page.render(<p>gone</p>));
		assert.equal(store.lingering, 3, "given back at the unmount");
		store.drain();
		assert.equal(store.lingering, 0, "drained");
		for (const workspace of shown) assert.equal(store.peek(Workspace, paramsKey({ workspace })), undefined);
		assert.deepEqual(page.errors, []);
	});

	// The linger is oldest first in the order readers left: a reader unmounted in one commit left before the keys a list
	// drops in the next, so at the cap it goes first.
	it("releases at the cap the reference that left first: an unmounted reader's before a list's later drops", async () => {
		const store = heldStoreOf(page.host);
		const show = (phase: number) =>
			page.render(
				<>
					{phase === 0 ? <Places places={many.slice(0, 1)} /> : null}
					<Places places={phase === 2 ? [] : many.slice(1, HELD_LINGER_CAP + 1)} />
				</>,
			);
		show(0);
		await page.screen.findByText("ready");
		await page.screen.findByText(readies(HELD_LINGER_CAP));
		flushSync(() => show(1));
		flushSync(() => show(2));
		await Promise.resolve();
		assert.equal(store.lingering, HELD_LINGER_CAP);
		const released = many
			.slice(0, HELD_LINGER_CAP + 1)
			.filter((workspace) => store.peek(Workspace, paramsKey({ workspace })) === undefined);
		assert.deepEqual(released, [many[0]], "the first to leave released first");
		assert.deepEqual(page.errors, []);
	});

	// StrictMode replays a mount's effects (cleanup, then setup) in development: the replay gives every reference back
	// into the linger, past its cap, and takes each again before the queued eviction runs, so none is released and held
	// anew (a flicker). A root of its own, whose StrictMode replays effects (the stand-in's page root doesn't).
	it("takes each reference once through StrictMode's replayed mount: nothing lingers, nothing is held twice", async () => {
		const store = heldStoreOf(page.host);
		let holds = 0;
		const hold = page.host.hold.bind(page.host);
		Object.assign(page.host, {
			hold: (...args: Parameters<typeof hold>) => {
				if (args[0] === Workspace) holds++;
				return hold(...args);
			},
		});
		let setups = 0;
		/** Counts its effect's setups: two at a replayed mount. */
		function Replayed() {
			useEffect(() => {
				setups++;
			}, []);
			return null;
		}
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		try {
			root.render(
				<StrictMode>
					<HostProvider host={page.host}>
						<Replayed />
						<Places places={many.slice(0, OVER)} />
					</HostProvider>
				</StrictMode>,
			);
			await waitFor(() => assert.equal(container.textContent, readies(OVER)));
			assert.equal(setups, 2, "the mount's effects were replayed");
			await waitFor(() => assert.equal(store.lingering, 0, "no take of the replay left lingering"));
			assert.equal(holds, OVER, "each reference held once");
		} finally {
			root.unmount();
			container.remove();
		}
		await waitFor(() => assert.equal(store.lingering, HELD_LINGER_CAP, "every take given back at the unmount"));
		assert.deepEqual(page.errors, []);
	});

	it("keeps its takes through StrictMode and a new array of the same params; takes anew for another read set or host", async () => {
		const other = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: many.map((workspace) => ({
						workspace,
						kind: ids.kind("pi.coding.project"),
						name: `B${workspace}`,
					})),
				},
			},
			context,
		);
		try {
			const store = heldStoreOf(page.host);
			const refOf = (workspace: WorkspaceId) => store.peek(Workspace, paramsKey({ workspace }));
			const shown = many.slice(0, OVER);
			/** The places' holds under `host`, reading their info (`named`) or nothing. */
			const render = async (host: PageStandIns, named: boolean) => {
				page.render(
					<StrictMode>
						<HostProvider host={host.host}>
							<Named named={named} places={[...shown]} />
						</HostProvider>
					</StrictMode>,
				);
				const prefix = host === page ? "" : "B";
				await page.screen.findByText(
					shown.map((workspace) => (named ? `${prefix}${workspace}` : "ready")).join(","),
				);
			};
			await render(page, true);
			const before = shown.map(refOf);
			await render(page, true);
			await render(page, false);
			await render(page, true);
			for (const [at, workspace] of shown.entries()) assert.equal(refOf(workspace), before[at], `${workspace} kept`);
			// Under another host: this one's takes all given back (the cap's worth lingers), the other's taken there.
			await render(other, true);
			await waitFor(() => assert.equal(store.lingering, HELD_LINGER_CAP));
			page.render(<p>gone</p>);
			await page.screen.findByText("gone");
			await waitFor(() => assert.equal(heldStoreOf(other.host).lingering, HELD_LINGER_CAP));
			assert.deepEqual(page.errors, []);
		} finally {
			await other.close(context);
		}
	});
});

describe("a reader moved under another host", () => {
	const place = ids.workspace("p0");
	/** A page whose one place is named `name`. */
	const named = (name: string) =>
		pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [{ workspace: place, kind: ids.kind("pi.coding.project"), name }],
				},
			},
			context,
		);

	it("never shows the first host's reference: each render reads its own host's", async () => {
		const a = await named("A");
		const b = await named("B");
		try {
			const reads: (readonly [string, string])[] = [];
			/** The place's name under the nearest host, each render's (host, name) kept. */
			function Reader({ host }: { readonly host: string }) {
				const hold = useHeld(Workspace, { workspace: place }, INFO);
				const name = hold.kind === "ready" ? hold.held.data.info.name : hold.kind;
				reads.push([host, name]);
				return <p>{name}</p>;
			}
			a.render(
				<HostProvider host={a.host}>
					<Reader host="A" />
				</HostProvider>,
			);
			await a.screen.findByText("A");
			a.render(
				<HostProvider host={b.host}>
					<Reader host="B" />
				</HostProvider>,
			);
			await a.screen.findByText("B");
			assert.deepEqual(
				reads.filter(([host, name]) => host === "B" && name === "A"),
				[],
			);
			assert.deepEqual(a.errors, []);
		} finally {
			await b.close(context);
			await a.close(context);
		}
	});
});

/** Holds each of `places`' `Workspace`, one list reading `info` (`named`: shows the names) or nothing (its kinds). */
function Named({ places, named }: { readonly places: readonly WorkspaceId[]; readonly named: boolean }) {
	const holds = useHeldEach(
		Workspace,
		places.map((workspace) => ({ workspace })),
		named ? INFO : NO_READ,
	);
	const shown = holds.map((hold) =>
		hold.kind === "ready" && named
			? (hold.held.data as { readonly info: { readonly name: string } }).info.name
			: hold.kind,
	);
	return <p>{shown.join(",")}</p>;
}

/** What `Named` reads of a place: its info. */
const INFO = ["info"] as const;

/** A word in two languages, to see the page's language change. */
const WORDS = plugin("test-words").messages({ en: { said: "hello" }, de: { said: "hallo" } });

// M3 recheck (Astra, part 2): a hook call's watch is made anew when a source loads or goes, or the language changes; a
// reader's own `Held` lived in its watch, so a second reader of a read set two readers took together took the first's
// then: a new answer with nothing changed.
describe("a reader's answer across its watch made anew, two readers of one read set", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [{ workspace: place, kind: ids.kind("pi.coding.project"), name: "Team" }],
				},
				language: "de",
				facets: [
					{
						name: "test-words",
						facet: defineFacet((_host, self) => self.contribute(Translations, WORDS.translations)),
					},
				],
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	for (const cold of [true, false])
		it(`keeps the list's Team answer while ${cold ? "Root loads" : "Root goes"} (useHeldEach)`, async () => {
			const teams: unknown[] = [];
			function Single() {
				const hold = useHeld(Workspace, { workspace: place }, INFO);
				return <p>single {hold.kind === "ready" ? hold.held.data.info.name : hold.kind}</p>;
			}
			function List({ drop }: { readonly drop: boolean }) {
				const holds = useHeldEach(
					Workspace,
					drop ? [{ workspace: place }] : [{ workspace: pi }, { workspace: place }],
					INFO,
				);
				const team = holds.at(-1)!;
				const shown = holds.map((hold) => (hold.kind === "ready" ? hold.held.data.info.name : hold.kind)).join(",");
				useLayoutEffect(() => {
					if (team.kind === "ready") teams.push(team);
				}, [team]);
				return <p>list {shown}</p>;
			}
			// Team is live before the readers come (and Root too, unless cold).
			const show = (step: number) =>
				page.render(
					<>
						<Places places={cold ? [place] : [pi, place]} />
						{step === 0 ? null : (
							<>
								<Single />
								<List drop={step === 2} />
							</>
						)}
					</>,
				);
			show(0);
			await page.screen.findByText(cold ? "ready" : "ready,ready");
			flushSync(() => show(1));
			await page.screen.findByText("list Root,Team");
			const ref = heldStoreOf(page.host).peek(Workspace, paramsKey({ workspace: place }))!;
			await waitFor(() => assert.equal(readSetsKept(ref), 2, "the anchor's read set and the readers'"));
			if (!cold) {
				flushSync(() => show(2));
				await page.screen.findByText("list Team");
			}
			assert.equal(new Set(teams).size, 1, "the list's one Team answer");
		});

	for (const warm of [false, true])
		it(`keeps nothing of an entry gone once the page released it (useHeldEach, ${warm ? "its first render ready" : "loading at first"})`, async () => {
			let root: WeakRef<object> | undefined;
			function List({ drop, n }: { readonly drop: boolean; readonly n: number }) {
				const holds = useHeldEach(
					Workspace,
					drop ? [{ workspace: place }] : [{ workspace: pi }, { workspace: place }],
					INFO,
				);
				const first = holds[0]!;
				useLayoutEffect(() => {
					if (!drop && first.kind === "ready") root = new WeakRef(first.held.data.info);
				}, [drop, first]);
				return (
					<p>{`list ${holds.map((hold) => (hold.kind === "ready" ? hold.held.data.info.name : hold.kind)).join(",")} ${n}`}</p>
				);
			}
			// Warm: Root and Team live before the list mounts, so its first render reads them (a closure kept from it
			// would keep Root's answer).
			if (warm) {
				page.render(<Places places={[pi, place]} />);
				await page.screen.findByText("ready,ready");
			}
			page.render(<List drop={false} n={0} />);
			await page.screen.findByText("list Root,Team 0");
			flushSync(() => page.render(<List drop n={1} />));
			await page.screen.findByText("list Team 1");
			// More commits: React's spare copy of the component holds the earlier answers no more.
			for (let n = 2; n < 5; n++) flushSync(() => page.render(<List drop n={n} />));
			const store = heldStoreOf(page.host);
			store.drain();
			assert.equal(store.peek(Workspace, paramsKey({ workspace: pi })), undefined, "Root released");
			assert.equal(await collected([root!]), true, "Root's info, its entry gone, collected while the list stays");
		});

	it("keeps each reader's answer across a change of language", async () => {
		const answers = [new Set<unknown>(), new Set<unknown>()];
		function Single({ at }: { readonly at: 0 | 1 }) {
			const hold = useHeld(Workspace, { workspace: place }, INFO);
			const { t } = useMessages(WORDS);
			useLayoutEffect(() => {
				if (hold.kind === "ready") answers[at]!.add(hold);
			});
			return <p>{`${at} ${t("said")} ${hold.kind === "ready" ? hold.held.data.info.name : hold.kind}`}</p>;
		}
		const show = (readers: boolean) =>
			page.render(
				<>
					<Places places={[place]} />
					{readers ? (
						<>
							<Single at={0} />
							<Single at={1} />
						</>
					) : null}
				</>,
			);
		show(false);
		await page.screen.findByText("ready");
		flushSync(() => show(true));
		await page.screen.findByText("1 hallo Team");
		const ref = heldStoreOf(page.host).peek(Workspace, paramsKey({ workspace: place }))!;
		await waitFor(() => assert.equal(readSetsKept(ref), 2, "the anchor's read set and the readers'"));
		page.behavior.setLanguage("en");
		await page.screen.findByText("1 hello Team");
		assert.deepEqual(
			answers.map((each) => each.size),
			[1, 1],
			"each reader's one answer through the language's change",
		);
	});
});

/** Twenty places under Root, each a workspace a reader may try. */
const TRIED = Array.from({ length: 20 }, (_, at) => ids.workspace(`tried-${at}`));

// M3 recheck (Astra, part 3): a hook call's memos lived in one map across its watches, and a watch made for an update
// React abandoned wrote into it: every reference such an update tried stayed reachable from the mounted reader.
describe("a mounted reader's updates React abandons", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: TRIED.map((workspace) => ({
						workspace,
						kind: ids.kind("pi.coding.project"),
						name: workspace,
					})),
				},
			},
			context,
		);
	});
	afterEach(() => page.close(context));

	/** The weak references to `TRIED`'s references, warm and then given back to the linger (none holds them). */
	async function warmed(show: (warm: boolean) => void): Promise<WeakRef<object>[]> {
		show(true);
		await page.screen.findByText(TRIED.map(() => "ready").join(","));
		const store = heldStoreOf(page.host);
		const refs = TRIED.map((workspace) => new WeakRef(store.peek(Workspace, paramsKey({ workspace }))!));
		flushSync(() => show(false));
		await waitFor(() => assert.equal(store.lingering, TRIED.length, "the tried places linger"));
		return refs;
	}

	/** Drains the store and answers how many of `refs` (all but the last tried: React may keep its last render) live. */
	async function kept(refs: readonly WeakRef<object>[]): Promise<number> {
		await new Promise((resolve) => setImmediate(resolve));
		const store = heldStoreOf(page.host);
		store.drain();
		assert.ok(
			TRIED.every((workspace) => store.peek(Workspace, paramsKey({ workspace })) === undefined),
			"the tried places released",
		);
		const earlier = refs.slice(0, -1);
		await collected(earlier);
		return earlier.filter((ref) => ref.deref() !== undefined).length;
	}

	for (const mode of ["transition", "suspend"] as const)
		it(`keeps no reference a ${mode === "transition" ? "cancelled transition" : "suspended urgent update"} tried (useHeld)`, async () => {
			const tried = new Set<WorkspaceId>();
			let go: (workspace: WorkspaceId) => void = () => {};
			const Reader = memo(function Reader({ workspace }: { readonly workspace: WorkspaceId }) {
				const hold = useHeld(Workspace, { workspace }, INFO);
				if (hold.kind !== "ready") return <p>reader {hold.kind}</p>;
				const name = hold.held.data.info.name;
				if (workspace !== pi) {
					tried.add(workspace);
					throw STALLED;
				}
				return <p>reader {name}</p>;
			});
			function Parent() {
				const [workspace, setWorkspace] = useState(pi);
				useLayoutEffect(() => {
					go = setWorkspace;
				});
				return (
					<Suspense fallback={<p>waiting</p>}>
						<Reader workspace={workspace} />
					</Suspense>
				);
			}
			const show = (warm: boolean) =>
				page.render(
					<>
						<Parent />
						{warm ? <Places places={TRIED} /> : null}
					</>,
				);
			const refs = await warmed(show);
			await page.screen.findByText("reader Root");
			// A cancelled transition goes back to Root after each; urgent updates suspend one after another (the fallback
			// shown, the reader's committed render kept hidden), back to Root once counted.
			for (const workspace of TRIED) {
				if (mode === "transition") {
					startTransition(() => go(workspace));
					await waitFor(() => assert.ok(tried.has(workspace), "the update read its answer"));
					flushSync(() => go(pi));
				} else flushSync(() => go(workspace));
			}
			assert.equal(tried.size, TRIED.length);
			assert.equal(await kept(refs), 0, "no reference an abandoned update tried kept");
			flushSync(() => go(pi));
			await page.screen.findByText("reader Root");
		});

	it("keeps no reference a cancelled transition of a list tried (useHeldEach)", async () => {
		const tried = new Set<unknown>();
		let go: (more: readonly WorkspaceId[]) => void = () => {};
		const Reader = memo(function Reader({ more }: { readonly more: readonly WorkspaceId[] }) {
			const holds = useHeldEach(
				Workspace,
				[pi, ...more].map((workspace) => ({ workspace })),
				INFO,
			);
			if (holds.some((hold) => hold.kind !== "ready")) return <p>reader loading</p>;
			const names = holds.map((hold) => (hold.kind === "ready" ? hold.held.data.info.name : hold.kind));
			if (more.length > 0) {
				tried.add(more);
				throw STALLED;
			}
			return <p>reader {names.join(",")}</p>;
		});
		function Parent() {
			const [more, setMore] = useState<readonly WorkspaceId[]>(NONE_MORE);
			useLayoutEffect(() => {
				go = setMore;
			});
			return (
				<Suspense fallback={<p>waiting</p>}>
					<Reader more={more} />
				</Suspense>
			);
		}
		const show = (warm: boolean) =>
			page.render(
				<>
					<Parent />
					{warm ? <Places places={TRIED} /> : null}
				</>,
			);
		const refs = await warmed(show);
		await page.screen.findByText("reader Root");
		// Each place alone after Root, in a transition the list never commits.
		for (const workspace of TRIED) {
			const more = [workspace];
			startTransition(() => go(more));
			await waitFor(() => assert.ok(tried.has(more), "the update read its answers"));
			flushSync(() => go(NONE_MORE));
		}
		await page.screen.findByText("reader Root");
		assert.equal(await kept(refs), 0, "no reference an abandoned update tried kept");
	});

	it("answers the list's committed array again after an update React abandoned, its answers the same", async () => {
		let go: (step: number) => void = () => {};
		let tried = 0;
		const arrays: (readonly unknown[])[] = [];
		function Probe() {
			const [step, setStep] = useState(0);
			const holds = useHeldEach(
				Workspace,
				(step === 1 ? [pi, TRIED[0]!] : [pi]).map((workspace) => ({ workspace })),
				INFO,
			);
			useLayoutEffect(() => {
				go = setStep;
				if (holds[0]!.kind === "ready") arrays.push(holds);
			});
			if (step === 1) {
				tried++;
				throw STALLED;
			}
			return (
				<p>{`step ${step} ${holds.map((hold) => (hold.kind === "ready" ? hold.held.data.info.name : hold.kind)).join(",")}`}</p>
			);
		}
		page.render(
			<Suspense fallback={<p>waiting</p>}>
				<Probe />
			</Suspense>,
		);
		await page.screen.findByText("step 0 Root");
		const before = arrays.at(-1)!;
		startTransition(() => go(1));
		await waitFor(() => assert.ok(tried > 0, "the update rendered"));
		flushSync(() => go(2));
		await page.screen.findByText("step 2 Root");
		const after = arrays.at(-1)!;
		assert.ok(after[0] === before[0], "Root's answer, the same");
		assert.ok(after === before, "the list's array, the same while every committed answer is");
	});
});

/** No place after Root. */
const NONE_MORE: readonly WorkspaceId[] = [];

describe("a refused hold", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({ allowWarnings: "the refused holds are reported" }, context);
	});
	afterEach(() => page.close(context));

	// A refusal is shared only while one reads it: a reader that comes after an empty commit attempts the hold anew,
	// whether it mounts in a layout effect of that commit, in a synchronous render after it, or in a later turn.
	for (const when of ["a layout effect", "a synchronous render", "a later turn"] as const)
		it(`is attempted anew by a reader mounting after an empty commit, in ${when}`, async () => {
			let attempts = 0;
			const hold = page.host.hold.bind(page.host);
			Object.assign(page.host, {
				hold: (...args: Parameters<typeof hold>) => {
					if (args[0] === TargetNames) attempts++;
					return hold(...args);
				},
			});
			let set!: (step: number) => void;
			/** One reader of a hold the host refuses (a text past its bound), then none, then another. */
			function Steps() {
				const [step, update] = useState(0);
				set = update;
				useLayoutEffect(() => {
					if (when === "a layout effect" && step === 1) update(2);
				}, [step]);
				return step === 1 ? <p>none</p> : <Refused name={step === 0 ? "first" : "second"} />;
			}
			page.render(<Steps />);
			await page.screen.findByText("first failed");
			// StrictMode's replayed mount gives the refusal back and attempts it again: a refusal lingers for no one.
			assert.equal(attempts, 2);
			flushSync(() => set(1));
			if (when === "a later turn") await Promise.resolve();
			if (when !== "a layout effect") flushSync(() => set(2));
			await page.screen.findByText("second failed");
			assert.equal(attempts, 4, "the second reader attempted the hold anew, at its mount and its replay");
		});
});

/** A reader of a `TargetNames` the host refuses (its text past the bound), showing `name` and its hold's kind. */
function Refused({ name }: { readonly name: string }) {
	const hold = useHeld(
		TargetNames,
		{ workspaces: "x".repeat(TARGET_NAMES_TEXT + 1), things: "", at: ids.workspace("") },
		["workspaces"],
	);
	return <p>{`${name} ${hold.kind}`}</p>;
}
