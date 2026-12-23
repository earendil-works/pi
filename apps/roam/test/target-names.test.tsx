// `useTargetNames` (`lists-page.ts`) in a page: workspaces and things by id, as the person may hold them (a
// place they stand at, present or inert; a thing they are let in on, at its place; none for the rest; an id holding a
// `,` none), held in chunks whose membership stays (`target-chunks.ts`, its own test: `test/things/target-chunks.test.ts`).
// Make-before-break: a More onto a partial chunk (120 → 170) and an id leaving the middle hand their chunk over, no
// old name absent at any render, the kept chunks' holds untouched, the replaced one given back once its successor
// answered; a replacement the host refuses lets the old one go all the same. A reorder builds nothing; the answer is
// one object while nothing changed, also over a new array of the same ids; an unmount gives back every hold. As
// committed: one ready answer through a fill, a removal and a dissolve with their releases; another host starts from no
// chunks, so none of the old host's ids is asked there. The World's side: `test/things/target-names-view.test.ts`.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { HostProvider } from "@earendil-works/chord/react";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	memoryLinkPair,
	type PiRoamPrincipal,
	plugin,
	Server,
	TargetNames,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type TargetNamesAnswer, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Suspense, startTransition, use, useLayoutEffect } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { callerKey } from "../src/app.ts";
import { TargetThingOrder, TargetWorkspaceOrder } from "../src/things/target-names.ts";
import { BY, worldPage } from "./world-page.tsx";

/** An Editor's page and `n` places in Team, `W0` to `W<n-1>`, in that order. */
async function withPlaces(n: number, options: { readonly expectErrors?: string } = {}) {
	const page = await componentPage({ builtIns: [], ...options });
	const { team: workspace, things } = page;
	const all: WorkspaceId[] = [];
	// In order, some at once: a make is a write of its own.
	for (let at = 0; at < n; at += 20)
		all.push(
			...(await Promise.all(
				Array.from({ length: Math.min(20, n - at) }, (_, i) =>
					things.makeWorkspace({ kind: Place.name, workspace, name: `W${at + i}`, input: {}, by: BY }),
				),
			)),
		);
	return { page, all };
}

/** Each render's inputs and answer. */
let renders: { readonly workspaces: readonly WorkspaceId[]; readonly answer: TargetNamesAnswer }[] = [];

/** Asks for `workspaces` and `things` (each render a new array of them), keeping each render's. */
function Probe({
	workspaces,
	things,
}: {
	readonly workspaces: readonly WorkspaceId[];
	readonly things: readonly ThingId[];
}) {
	renders.push({ workspaces, answer: useTargetNames({ workspaces: [...workspaces], things: [...things] }) });
	return null;
}

/** The answer of the last render. */
const last = () => renders.at(-1)!.answer;

/** Renders the probe over `workspaces` and waits until a render of them is in (then `ready` holds). */
async function show(page: ComponentPage, workspaces: readonly WorkspaceId[], ready: () => boolean = () => true) {
	page.render(<Probe things={[]} workspaces={workspaces} />);
	await waitFor(() => {
		assert.equal(renders.at(-1)?.workspaces, workspaces);
		assert.ok(ready());
	});
}

/**
 * The page's takes of `TargetNames`, each chunk's workspaces text: the held store takes each through its host's `hold`,
 * so this counts the page's real takes.
 */
function countedTakes(page: Pick<ComponentPage, "host">): string[] {
	const taken: string[] = [];
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			if (args[0].name === TargetNames.name) taken.push((args[1] as { readonly workspaces: string }).workspaces);
			return hold(...args);
		},
	});
	return taken;
}

/** The most of `names` absent in any render since `from`. */
const mostAbsent = (from: number, names: readonly WorkspaceId[]) =>
	Math.max(0, ...renders.slice(from).map(({ answer }) => names.filter((id) => !answer.workspaces.has(id)).length));

describe("useTargetNames", () => {
	beforeEach(() => {
		renders = [];
	});

	it("names the places the person stands at and the things they are let in on, by id, none for the rest", async () => {
		// Pi is on the way to where the person stands, no more; Hidden is private; Open is a thing they are let in on.
		const { page, ...at } = await worldPage({ builtIns: [] }, async ({ pi, team, things, thing, place, role }) => {
			const hidden = await place("Hidden", pi);
			await things.setPrivate({ workspace: hidden, private: true });
			const [open, closed] = [await thing(DocumentKind, "Open"), await thing(DocumentKind, "Closed")];
			await role(team, "none", { thing: closed });
			return { pi, mine: await place("Mine"), hidden, p: team, open, closed };
		});
		// An id holding a `,` names nothing, and never the ids it would split into.
		const workspaces = [at.pi, at.mine, at.hidden, ids.workspace("missing"), ids.workspace(`${at.mine},${at.p}`)];
		const things = [at.open, at.closed, ids.thing("missing")];
		page.render(<Probe things={things} workspaces={workspaces} />);
		await waitFor(() => assert.equal(last().loading, false));
		assert.deepEqual(
			[...last().workspaces.values()]
				.map(({ workspace, name, present }) => `${workspace}=${name}:${present}`)
				.sort(),
			[`${at.mine}=Mine:true`, `${at.pi}=Root:false`].sort(),
		);
		assert.deepEqual(
			[...last().things.values()].map(({ thing, workspace, name }) => `${thing}=${name}@${workspace}`),
			[`${at.open}=Open@${at.p}`],
		);
	});

	it("hands over a filled chunk on a More, 120 → 170: no old name absent at any render, the full chunks untouched", async () => {
		const { page, all } = await withPlaces(170);
		const taken = countedTakes(page);
		const old = all.slice(0, 120);
		await show(page, old, () => last().workspaces.size === 120);
		assert.equal(taken.length, 3);
		const before = last();
		const from = renders.length;
		await show(page, all, () => last().workspaces.size === 170);
		assert.equal(mostAbsent(from, old), 0, "no old name absent while the new chunks load");
		assert.equal(taken.length, 5, "two new chunks: the filled third and one for the rest");
		for (const id of old.slice(0, 100))
			assert.equal(last().workspaces.get(id), before.workspaces.get(id), `${id} kept`);
		// The replaced chunk is given back once its successor answered: it lingers, unused.
		await waitFor(() => assert.equal(heldStoreOf(page.host).lingering, 1));
	});

	it("hands over the chunk an id leaves: its other names never absent, the other chunks untouched", async () => {
		const { page, all } = await withPlaces(150);
		const taken = countedTakes(page);
		await show(page, all, () => last().workspaces.size === 150);
		const before = last();
		const from = renders.length;
		const left = all.filter((id) => id !== all[60]!);
		await show(page, left, () => !last().loading && !last().workspaces.has(all[60]!));
		assert.equal(mostAbsent(from, left), 0, "no other name absent while its chunk is handed over");
		assert.equal(taken.length, 4, "one chunk rebuilt");
		const changed = left.filter((id) => last().workspaces.get(id) !== before.workspaces.get(id));
		assert.ok(
			changed.every((id) => all.indexOf(id) >= 50 && all.indexOf(id) < 100),
			"only its chunk's rows anew",
		);
	});

	it("builds nothing for a reorder, answers the same object over a new array of the same ids, gives back every hold at the unmount", async () => {
		const { page, all } = await withPlaces(120);
		const taken = countedTakes(page);
		await show(page, all, () => last().workspaces.size === 120);
		const before = last();
		await show(page, [...all]);
		assert.equal(last(), before, "the same answer over the same ids");
		await show(page, [...all].reverse());
		assert.equal(last(), before, "the same answer over the ids reordered");
		assert.equal(taken.length, 3, "nothing built");
		// A rename: that row anew, the others kept.
		await page.things.renameWorkspace({ workspace: all[7]!, name: "Seven" });
		await waitFor(() => assert.equal(last().workspaces.get(all[7]!)?.name, "Seven"));
		const changed = all.filter((id) => last().workspaces.get(id) !== before.workspaces.get(id));
		assert.deepEqual(changed, [all[7]!]);
		// Unmounted, every chunk's hold is given back: each lingers, none in use; drained, none is left.
		page.render(<p>gone</p>);
		const store = heldStoreOf(page.host);
		await waitFor(() => assert.equal(store.lingering, 3));
		store.drain();
		for (const text of taken)
			assert.equal(store.peek(TargetNames, paramsKey({ workspaces: text, things: "" })), undefined);
	});

	it("lets the replaced chunk go when its replacement is refused, and gives back every hold at the unmount", async () => {
		const { page, all } = await withPlaces(49, { expectErrors: "the refused chunk is reported" });
		await show(page, all.slice(0, 48), () => last().workspaces.size === 48);
		const store = heldStoreOf(page.host);
		page.calls.refuseHolds(TargetNames, "The names are down.");
		await show(page, all, () => !last().loading);
		// The old chunk went once its successor settled (refused): it lingers, and the refused one names nothing.
		await waitFor(() => assert.equal(store.lingering, 1));
		assert.equal(last().workspaces.size, 0);
		page.render(<p>gone</p>);
		await waitFor(() => assert.equal(store.lingering, 1, "nothing in use: the refusal is no reference"));
		store.drain();
		assert.equal(store.lingering, 0);
	});
});

describe("useTargetNames, as committed", () => {
	/** Each commit's inputs and answer (a layout effect per commit). */
	let commits: { readonly workspaces: readonly WorkspaceId[]; readonly answer: TargetNamesAnswer }[] = [];

	/** Asks for `workspaces`, keeping each commit's answer. */
	function Committed({ workspaces }: { readonly workspaces: readonly WorkspaceId[] }) {
		const answer = useTargetNames({ workspaces });
		useLayoutEffect(() => {
			commits.push({ workspaces, answer });
		});
		return null;
	}

	/** Renders `workspaces` and waits until a commit of them names them all. */
	async function shown(on: ComponentPage, workspaces: readonly WorkspaceId[]) {
		on.render(<Committed workspaces={workspaces} />);
		await waitFor(() => {
			const answer = commits.at(-1);
			assert.equal(answer?.workspaces, workspaces);
			assert.equal(answer?.answer.workspaces.size, workspaces.length);
			assert.equal(answer?.answer.loading, false);
		});
	}

	// A handover's release changes the holds, not what is shown: an effect keyed on the answer runs once per change.
	const cases: readonly [string, (at: number) => boolean, (at: number) => boolean, number][] = [
		["a fill, 120 → 170", (at) => at < 120, (at) => at < 170, 1],
		["a removal from 200", () => true, (at) => at !== 63, 1],
		["a dissolve, 200 → 80", () => true, (at) => at % 50 < 10 || at >= 150, 3],
	];
	for (const [what, inBefore, inAfter, released] of cases)
		it(`answers one object through ${what} and its release, every name shown throughout`, async () => {
			commits = [];
			const { page, all } = await withPlaces(200);
			const [before, after] = [inBefore, inAfter].map((shows) => all.filter((_, at) => shows(at))) as [
				WorkspaceId[],
				WorkspaceId[],
			];
			const store = heldStoreOf(page.host);
			await shown(page, before);
			commits = [];
			await shown(page, after);
			await waitFor(() => assert.equal(store.lingering, released, "the replaced holds given back"));
			const kept = before.filter((id) => after.includes(id));
			assert.ok(
				commits.every(({ answer }) => kept.every((id) => answer.workspaces.has(id))),
				"no name absent",
			);
			assert.ok(
				commits.every(({ answer }) => [...answer.workspaces.keys()].every((id) => after.includes(id))),
				"no name of an id no longer asked",
			);
			const ready = new Set(commits.map(({ answer }) => answer).filter(({ loading }) => !loading));
			assert.equal(ready.size, 1, "one ready answer through the handover and its release");
		});

	// The chunks are derived during render and stored only once a commit shows them: a render React abandons leaves
	// nothing of its ids behind (no hold of them taken, none kept retiring for the next commit).
	it("takes no hold for the ids of a render React abandons", async () => {
		const { page, all } = await withPlaces(2);
		const taken = countedTakes(page);
		const [a, b] = all as [WorkspaceId, WorkspaceId];
		let rendered: readonly WorkspaceId[] = [];
		/** Asks for `workspaces` beside a child that suspends while `gate` is unsettled. */
		function Asking({
			workspaces,
			gate,
		}: {
			readonly workspaces: readonly WorkspaceId[];
			readonly gate?: Promise<void>;
		}) {
			rendered = workspaces;
			const answer = useTargetNames({ workspaces });
			return (
				<>
					<p>{[...answer.workspaces.values()].map(({ name }) => name).join(",")}</p>
					<Suspense fallback={<p>waiting</p>}>
						<Gate gate={gate} />
					</Suspense>
				</>
			);
		}
		page.render(<Asking workspaces={[a]} />);
		await page.screen.findByText("W0");
		let open!: () => void;
		const gate = new Promise<void>((resolve) => {
			open = resolve;
		});
		// B rendered in a transition that suspends: React keeps A on screen and commits nothing of B.
		startTransition(() => page.render(<Asking gate={gate} workspaces={[b]} />));
		await waitFor(() => assert.equal(rendered[0], b, "B rendered"));
		page.render(<Asking workspaces={[a]} />);
		open();
		await waitFor(() => assert.equal(rendered[0], a));
		await page.screen.findByText("W0");
		assert.deepEqual(taken, [a], "only A's chunk held: B's render left nothing");
		assert.equal(heldStoreOf(page.host).lingering, 0);
	});

	it("starts from no chunks on another host: none of the old host's ids is asked there", async () => {
		const page = await componentPage({ builtIns: [] });
		const [onA, onB] = [page.team, ids.workspace("only-on-b")];
		const other = await onlyOn(page, onB);
		try {
			const asked = countedTakes(other);
			/** The probe under `host`'s page asking for `workspace`, its name shown. */
			function Named({ workspace }: { readonly workspace: WorkspaceId }) {
				return <p>{useTargetNames({ workspaces: [workspace] }).workspaces.get(workspace)?.name}</p>;
			}
			const render = async (host: Host<PiRoamPrincipal>, workspace: WorkspaceId, name: string) => {
				page.render(
					<HostProvider host={host}>
						<Named workspace={workspace} />
					</HostProvider>,
				);
				await page.screen.findByText(name);
			};
			await render(page.host, onA, "Team");
			await render(other.host, onB, onB);
			await waitFor(() => assert.equal(heldStoreOf(page.host).lingering, 1, "A's hold given back on A"));
			assert.deepEqual(asked, [onB], "B asked for B's id alone");
		} finally {
			await other.close();
		}
	});
});

/** Another page host in the page, on a server of its own that names `workspace` by its id. */
async function onlyOn(
	page: ComponentPage,
	workspace: WorkspaceId,
): Promise<{ readonly host: Host<PiRoamPrincipal>; close(): Promise<void> }> {
	const onError = (error: unknown) => console.error(error);
	const anna: PiRoamPrincipal = { kind: "person", person: page.person, name: page.name };
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		onError,
	});
	const row = { workspace, kind: Place.name, name: workspace, present: true };
	const rows = plugin("test").local("target-names", {
		version: 1,
		params: {},
		members: {
			workspaces: TargetWorkspaceOrder,
			things: TargetThingOrder,
		},
	});
	const facet = defineFacet((host) => {
		const of =
			<T,>(value: T[]) =>
			async () => ({ value, detach: () => {} });
		host.serve(rows, (_params, self) => ({ workspaces: self.ordered(of([row])), things: self.ordered(of([])) }));
		host.serve(
			TargetNames,
			(_params, _principal, _admitted, self) => {
				const named = self.get(rows, {});
				return {
					workspaces: self.list("workspaces", named.workspaces).value,
					things: self.list("things", named.things).value,
				};
			},
			{ admit: () => constant(allow({})) },
		);
	});
	await server.load([{ name: "test.names", facet }], context);
	const host = createHost<PiRoamPrincipal>({ principal: anna, principalKey: callerKey, onError });
	await host.load([], context);
	const [up, down] = memoryLinkPair();
	host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
	server.accept(down, { principal: anna, trusted: true }, context);
	return {
		host,
		close: async () => {
			await host.close(context);
			await server.close(context);
		},
	};
}

/** Suspends while `gate` is unsettled (none: never). */
function Gate({ gate }: { readonly gate?: Promise<void> }) {
	if (gate !== undefined) use(gate);
	return null;
}
