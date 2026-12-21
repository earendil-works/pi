// Which read members a holder uses (`src/api/v1/web/read-tracker.ts`), each rule a case.
// - The tracker alone: a ready answer's wrapper keeps the shared values, `can` and `plain` (the same objects), is the
//   same while the answer is and new when it changes, also when it moves in the list (a front entry dropped); the array
//   keeps its identity while each answer does; a wrapper's reference is the shared `Held`'s (`useAction`).
// - On page stand-ins, a component holding Pi's workspace reading `info`:
//   - never using it is reported once its component unmounts, once per component and member however many instances,
//     named by its call site;
//   - using it in render, in an effect, in a handler, or in a child given `held` or `held.data` is no warning;
//   - a hold never ready, and a remount in one commit (`StrictMode`) before a handler uses it, are none;
//   - `useHeldEach` pools its holds' uses;
//   - a page hold (`pageHold`) reading what it never uses is none, while a component beside it reading the same is;
//   - without `allowWarnings` a warning is an error and the stand-ins' close throws on it.
// In a browser (the page hiding, the driver's record): `read-tracker-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Contract, BACKGROUND_CONTEXT as context, defineFacet, Workspace } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Hold, pageHold, useHeld, useHeldEach, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { type ReactNode, StrictMode, useEffect, useState } from "react";
import { heldOf, RESOURCE } from "../src/api/v1/web/access.ts";
import { namedHolder, ReadTracker } from "../src/api/v1/web/read-tracker.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");

/** What the probes read: Pi's info. */
const INFO = ["info"] as const;

/** The warning a probe that never uses `info` gets, by its component's name. */
function unused(component: string): RegExp {
	return new RegExp(
		`warning: pi-roam: ${component} \\(.*\\) reads "info" but never uses it: it re-renders on every change to it\\. Drop it from read\\.$`,
	);
}

/** Holds Pi reading `info`, uses nothing of it but the hold's kind. */
function Unused() {
	const hold = useWorkspace(pi, INFO);
	return <p data-probe={hold.kind} />;
}

/** Holds Pi reading `info` and shows its name. */
function InRender() {
	const hold = useWorkspace(pi, INFO);
	return <p data-probe={hold.kind}>{hold.kind === "ready" ? hold.held.data.info.name : ""}</p>;
}

/** Holds Pi reading `info`, reads it in an effect. */
function InEffect() {
	const hold = useWorkspace(pi, INFO);
	const [name, setName] = useState("");
	useEffect(() => {
		if (hold.kind === "ready") setName(hold.held.data.info.name);
	}, [hold]);
	return <p data-probe={hold.kind} data-name={name} />;
}

/** Holds Pi reading `info`, reads it only when its button is pressed. */
function InHandler() {
	const hold = useWorkspace(pi, INFO);
	const [name, setName] = useState("");
	return (
		<button
			data-probe={hold.kind}
			data-name={name}
			onClick={() => setName(hold.kind === "ready" ? hold.held.data.info.name : "")}
			type="button"
		>
			read
		</button>
	);
}

/** Holds Pi reading `info`, passes `held` (or `held.data`) to a child that reads it. */
function InChild({ data }: { readonly data: boolean }) {
	const hold = useWorkspace(pi, INFO);
	if (hold.kind !== "ready") return <p data-probe={hold.kind} />;
	return data ? <DataName data={hold.held.data} /> : <HeldName held={hold.held} />;
}

/** A child given a `held`. */
function HeldName({ held }: { readonly held: { readonly data: { readonly info: { readonly name: string } } } }) {
	return <p data-probe="ready">{held.data.info.name}</p>;
}

/** A child given a `held.data`. */
function DataName({ data }: { readonly data: { readonly info: { readonly name: string } } }) {
	return <p data-probe="ready">{data.info.name}</p>;
}

/** Holds nothing ready: no workspace named. */
function NeverReady() {
	const hold = useWorkspace(undefined, INFO);
	return <p data-probe={hold.kind} />;
}

/** Holds Pi and Team reading `info`, uses Team's alone. */
function Each() {
	const holds = useHeldEach(Workspace, EACH, INFO);
	const second = holds[1];
	return (
		<p data-probe={holds.every((hold) => hold.kind === "ready") ? "ready" : "loading"}>
			{second?.kind === "ready" ? second.held.data.info.name : ""}
		</p>
	);
}

const EACH = [{ workspace: pi }, { workspace: team }];

/** Every answer `Moving` got last. */
let moving: readonly Hold<typeof Workspace, typeof INFO>[] = [];

/** Holds `places` reading `info`, shows their names. */
function Moving({ places }: { readonly places: readonly (typeof pi)[] }) {
	moving = useHeldEach(
		Workspace,
		places.map((workspace) => ({ workspace })),
		INFO,
	);
	return (
		<p data-probe="moving">
			{moving.map((hold) => (hold.kind === "ready" ? hold.held.data.info.name : "-")).join(",")}
		</p>
	);
}

/** Holds Team reading `info`, shows its name. */
function TeamReader() {
	const hold = useHeld(Workspace, { workspace: team }, INFO);
	return <p>{hold.kind === "ready" ? hold.held.data.info.name : "-"}</p>;
}

/** A page hold keeping Pi with `info` followed for the page's life, using nothing of it (it shows its kind for the test). */
function UnusedHold() {
	const hold = useWorkspace(pi, INFO);
	return <p data-probe={hold.kind} />;
}

/** A plugin registering `UnusedHold`. */
const HOLDING = { name: "holding", facet: defineFacet((_host, self) => pageHold(self, UnusedHold)) };

/** A page stand-in with Pi and Team below it, warnings kept apart unless `strict`. */
function opened(strict = false, facets: readonly (typeof HOLDING)[] = []): Promise<PageStandIns> {
	return pageStandIns(
		{
			facets,
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [{ workspace: team, kind: ids.kind("pi.test-places.place"), name: "Team" }],
			},
			...(strict ? {} : { allowWarnings: "the probes read what they never use on purpose" }),
		},
		context,
	);
}

/** Waits until every probe shows a ready hold. */
async function ready(): Promise<void> {
	await waitFor(() => {
		const probes = [...document.querySelectorAll("[data-probe]")];
		assert.ok(probes.length > 0 && probes.every((probe) => (probe as HTMLElement).dataset.probe === "ready"));
	});
}

/** Whether the sentinel's unmount ran: React runs every passive cleanup of an unmount in one pass. */
const sentinel = { unmounted: false };

/** Renders `node` beside a sentinel whose cleanup marks when the page's passive cleanups ran. */
function render(page: PageStandIns, node: ReactNode): void {
	sentinel.unmounted = false;
	page.render(
		<>
			{node}
			<Sentinel />
		</>,
	);
}

/** Marks its unmount; mounted again (StrictMode's replayed mount, every page stand-in's), it is mounted. */
function Sentinel() {
	useEffect(() => {
		sentinel.unmounted = false;
		return () => {
			sentinel.unmounted = true;
		};
	}, []);
	return null;
}

/** Unmounts what the page shows and lets the unmount's checks run (each a microtask after its cleanup). */
async function unmounted(page: PageStandIns): Promise<void> {
	page.render(null);
	await waitFor(() => assert.ok(sentinel.unmounted));
	await Promise.resolve();
}

describe("a hook call's tracker", () => {
	const Type = Workspace as unknown as Contract;
	const ref = { info: undefined, granted: undefined };
	/** The reader's own memo (no reader subscribed: the answer is this test's). */
	const own = { last: undefined };
	/** A ready answer of `info` with `value`. */
	const answer = (value: unknown) => {
		const held = heldOf(Type, ref, undefined, INFO, "info", [value], own);
		return { kind: "ready", held } as const;
	};

	it("keeps the shared values, can and plain; the same wrapper while the answer is, a new one when it changes", () => {
		const tracker = new ReadTracker({}, namedHolder("probe"));
		const info = { name: "Pi" };
		const first = answer(info);
		const answers = [first];
		const wrapped = tracker.wrap(answers);
		const held = (wrapped[0] as typeof first).held;
		assert.notEqual(held, first.held, "the call's own wrapper");
		assert.equal((held.data as { info: unknown }).info, info, "the value as it is");
		assert.equal(held.can, first.held.can);
		assert.equal(held.plain, first.held.plain);
		assert.equal(tracker.wrap(answers), wrapped, "the same array for the same answers");
		assert.equal(tracker.wrap([first]), wrapped, "and for a new array of the same answers");
		const next = tracker.wrap([answer({ name: "Pi 2" })]);
		assert.notEqual(next, wrapped);
		assert.notEqual((next[0] as typeof first).held, held, "a new wrapper for a new answer");
	});

	it("keeps an answer's wrapper when it moves in the list", () => {
		const tracker = new ReadTracker({}, namedHolder("probe"));
		const first = answer({ name: "Pi" });
		const second = answer({ name: "Team" });
		const both = tracker.wrap([first, second]);
		assert.equal(tracker.wrap([second])[0], both[1], "the second answer, now first, keeps its wrapper");
		assert.equal(tracker.wrap([second, first])[1], both[0], "and the first, back in second place");
	});

	it("keeps a retained hold's identity when an entry before it goes (useHeldEach), beside a second reader", async () => {
		const page = await opened();
		try {
			// A second reader of Team's `info`, mounted with the list and subscribed before it: its `Held` is the one the
			// read set's readers share, yet the list keeps its own.
			page.render(
				<>
					<TeamReader />
					<Moving places={[pi, team]} />
				</>,
			);
			await waitFor(() => assert.equal(document.querySelector('[data-probe="moving"]')?.textContent, "Root,Team"));
			const before = moving;
			page.render(
				<>
					<TeamReader />
					<Moving places={[team]} />
				</>,
			);
			await waitFor(() => assert.equal(moving.length, 1));
			assert.equal(moving[0], before[1], "Team's state, grant and data did not change");
		} finally {
			await page.close(context);
		}
	});

	it("carries the shared Held's Resource on its wrapper (what useAction owns its calls by)", () => {
		const tracker = new ReadTracker({}, namedHolder("probe"));
		const first = answer({ name: "Pi" });
		const [wrapped] = tracker.wrap([first]);
		assert.equal((wrapped as typeof first).held[RESOURCE], first.held[RESOURCE], "the wrapper names the held object");
	});

	it("checks nothing for a remount in one commit (an unmount and a mount before the microtask)", async () => {
		const tracker = new ReadTracker({}, namedHolder("remounted"));
		tracker.wrap([answer({ name: "Pi" })]);
		const unmount = tracker.mount();
		unmount();
		tracker.mount();
		const written: unknown[] = [];
		const warn = console.warn;
		console.warn = (...args: unknown[]) => void written.push(args);
		try {
			await Promise.resolve();
			await Promise.resolve();
		} finally {
			console.warn = warn;
		}
		assert.deepEqual(written, [], "no warning for a remount in one commit");
	});

	it("passes loading, unavailable and failed answers as they are", () => {
		const tracker = new ReadTracker({}, namedHolder("probe"));
		const holds = [{ kind: "loading" }, { kind: "unavailable", why: undefined }, { kind: "failed", error: "x" }];
		assert.deepEqual(
			tracker.wrap(holds).map((hold, at) => hold === holds[at]),
			[true, true, true],
		);
	});
});

describe("a member read and never used", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("is reported when its component unmounts, once per component and member, by its call site", async () => {
		page = await opened();
		render(
			page,
			<>
				<Unused />
				<Unused />
			</>,
		);
		await ready();
		assert.deepEqual(page.warnings, [], "nothing while mounted");
		await unmounted(page);
		assert.equal(page.warnings.length, 1, "one warning for the member never used");
		assert.match(page.warnings[0]!, unused("Unused"));
	});

	for (const [use, Probe] of [
		["in render", () => <InRender />],
		["in an effect", () => <InEffect />],
		["in a child given held", () => <InChild data={false} />],
		["in a child given held.data", () => <InChild data={true} />],
	] as const) {
		it(`is none when used ${use}`, async () => {
			page = await opened();
			render(page, <Probe />);
			await ready();
			await unmounted(page);
			assert.deepEqual(page.warnings, [], "no warning for a member used");
		});
	}

	it("is none when used in a handler, also after a remount in one commit (StrictMode)", async () => {
		page = await opened();
		render(
			page,
			<StrictMode>
				<InHandler />
			</StrictMode>,
		);
		await ready();
		fireEvent.click(document.querySelector("[data-probe]")!);
		await waitFor(() => assert.equal((document.querySelector("[data-probe]") as HTMLElement).dataset.name, "Root"));
		await unmounted(page);
		assert.deepEqual(page.warnings, [], "no warning for a member a handler used after a remount");
	});

	it("is none for a hold never ready", async () => {
		page = await opened();
		render(page, <NeverReady />);
		await waitFor(() => assert.ok(document.querySelector('[data-probe="loading"]') !== null));
		await unmounted(page);
		assert.deepEqual(page.warnings, []);
	});

	it("pools the uses of useHeldEach's holds", async () => {
		page = await opened();
		render(page, <Each />);
		await ready();
		await unmounted(page);
		assert.deepEqual(page.warnings, []);
	});

	it("is none for a page hold, and reported for a component beside it reading the same", async () => {
		const holding = await opened(false, [HOLDING]);
		render(holding, <Unused />);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-probe="ready"]').length, 2));
		await holding.close(context);
		assert.equal(holding.warnings.length, 1, "the component's alone");
		assert.match(holding.warnings[0]!, unused("Unused"));
	});

	it("is an error without allowWarnings, and the close throws on it", async () => {
		const strict = await opened(true);
		render(strict, <Unused />);
		await ready();
		await unmounted(strict);
		assert.match(String(strict.errors[0]), unused("Unused"));
		await assert.rejects(strict.close(context), (error: AggregateError) =>
			error.errors.some((failed) => /the page warned/.test(String(failed))),
		);
	});
});
