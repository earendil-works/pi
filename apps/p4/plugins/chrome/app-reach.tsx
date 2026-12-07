// What the app switcher reaches (target §21 "The chrome"): the workspaces of an anchored app's root kind the reader can
// reach, each once: those on the reader's own paths, inert ancestors included (each place's path rows, through
// `Locate`), and those below the reader's places where the reader is present (`DescendantsList`). The places are the
// workspaces the reader can open: Pi's children they are present in, and below each one they hold inert (a level on the
// way to where they are present) its own places, walked down a level at a time (one `Workspace` hold per level, its
// `children`). `AppReach`, the chrome's page hold, holds the levels and each place's reach for the page's life and
// tells the page's one `ReachStore` (one per Chord host); the switcher and the phone's places sheet read it with
// `useReached`, so opening either fetches nothing and mounts nothing (`reach-store.ts` merges what each place
// reaches). The roots on the current path come from the page's own path rows (`switcher.ts`), not from here.

import {
	type ChildRow,
	type Host,
	type KindName,
	type PathRow,
	PI_WORKSPACE,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	Apps,
	useDescendants,
	useHost,
	useLocate,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { type ReachedRoot, ReachStore } from "./reach-store.ts";

/** The workspace kinds rooting an app, as the lists take them. */
type Kinds = readonly { readonly name: KindName }[];

/** The chrome's page hold: what every place reaches, held for the page's life and told to its store. */
export function AppReach() {
	const apps = useRegistry(Apps);
	const store = storeOf(useHost());
	// One array per change of the apps (a source's identity for the lists' `kinds`, never a comparison).
	const kinds = useMemo(() => (apps === undefined ? [] : [...apps.byRoot.keys()].map((name) => ({ name }))), [apps]);
	if (kinds.length === 0) return null;
	return <Level kinds={kinds} store={store} workspace={PI_WORKSPACE} />;
}

/**
 * Level `workspace` (`""`: Pi's) held: each row the reader is present in a place whose reach is held, each inert row's
 * own level held in its stead.
 */
function Level(props: { readonly workspace: WorkspaceId; readonly kinds: Kinds; readonly store: ReachStore }) {
	const { workspace, kinds, store } = props;
	const held = useWorkspace(workspace === PI_WORKSPACE ? undefined : workspace, CHILDREN);
	const rows = useWatch(held.kind === "ready" ? held.ref.children : undefined)?.rows ?? NO_ROWS;
	return rows.map((row) =>
		row.presence.kind === "inert" ? (
			<Level key={row.workspace} kinds={kinds} store={store} workspace={row.workspace} />
		) : (
			<PlaceReach key={row.workspace} kinds={kinds} place={row.workspace} store={store} />
		),
	);
}

/** A level's hold names its children: the first answer carries them. */
const CHILDREN = { follow: ["children"] } as const;

/** No rows yet (a level's hold or its children loading). */
const NO_ROWS: readonly ChildRow[] = [];

/** What place `place` reaches of `kinds`: the matching rows of its own path, and those below it. */
function PlaceReach(props: { readonly place: WorkspaceId; readonly kinds: Kinds; readonly store: ReachStore }) {
	const { place, kinds, store } = props;
	const located = useLocate({ workspace: place });
	const below = useDescendants(place, { kinds });
	const path = located.kind === "ready" ? located.path : undefined;
	const rows = below.kind === "ready" ? below.rows : undefined;
	const reached = useMemo(() => {
		const names = new Set(kinds.map(({ name }) => name));
		const onPath = (path ?? []).flatMap((row, at) => (names.has(row.kind) ? reachedOn(path!, row, at) : []));
		const under = (rows ?? []).map(({ workspace, kind, name, path }) => ({ workspace, kind, name, opens: path }));
		return [...onPath, ...under];
	}, [kinds, path, rows]);
	useEffect(() => {
		store.set(place, reached);
		return () => store.delete(place);
	}, [store, place, reached]);
	return null;
}

/**
 * Path row `row` at index `at` of a place's path as reached: present, it opens itself; inert, it opens the place
 * inside the app, which the app draws rooted at `row` only if no deeper row of the path is of its kind, so
 * an inert row with one below it is not reached here (it would select the deeper one).
 */
function reachedOn(path: readonly PathRow[], row: PathRow, at: number): ReachedRoot[] {
	const self = { workspace: row.workspace, kind: row.kind, name: row.name };
	if (row.present) return [{ ...self, opens: path.slice(0, at + 1).map(({ workspace }) => workspace) }];
	if (path.slice(at + 1).some(({ kind }) => kind === row.kind)) return [];
	return [{ ...self, opens: path.map(({ workspace }) => workspace) }];
}

/** Each Chord host's page store. */
const stores = new WeakMap<Host, ReachStore>();

/** `chord`'s page store, made at its first use. */
function storeOf(chord: Host): ReachStore {
	let store = stores.get(chord);
	if (store === undefined) {
		store = new ReachStore();
		stores.set(chord, store);
	}
	return store;
}

/** What the reader reaches off the current path, as the page hold has it now. */
export function useReached(): readonly ReachedRoot[] {
	const store = storeOf(useHost());
	return useSyncExternalStore(store.subscribe, store.merged);
}
