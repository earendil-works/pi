// The things layer's page probe (`lists-page.test.ts`, `thing-part.test.ts`): the page's one slot showing what one hook
// or part answers, chosen by the address's `?probe=` (`things`, `managed`, `children` (the workspace's
// hold's `info` and `children`), `archived`, `people`, `picker`, `agents`, `locate`: of thing `t=`; `selection`: the
// probe's Selection of the last hour, or of all with `all=`; `places`: the probe's Selection by place; `part`:
// `ThingPart` of thing `t=` with `part=`, read-only with `readOnly=`; `make`: `KindMake` of `kind=`), on the workspace
// `w=`, with the filters the test sets in its params (`of=documents`, `from=above`, `purpose=...`, `query=...`), its
// answer as JSON (and a button for a paged list's `more`); the screen's id (`useScreenId`); buttons that navigate away,
// replace the address in place, go to a new entry showing the archive list again (page-wide with
// `screen=pi.page`), and go to a new entry with the query `requery=` names (the probe staying mounted), each keeping
// `w=`. Test code: plain elements.

import {
	defineFacet,
	type KindName,
	obj,
	str,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	type MakeProps,
	navigate,
	type PagedHold,
	redirect,
	SettingsIcon,
	ThingPart,
	thingPage,
	useAction,
	useArchived,
	useLocate,
	useMakeState,
	useManagedThings,
	usePeople,
	useScreenId,
	useSelection,
	useThings,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import {
	KindMake,
	type ListKind,
	PageRoot,
	useAgentsPicker,
	usePicker,
	useRoute,
} from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { listsProbePlugin } from "./plugin.ts";
import { ByPlace, Here, Recent } from "./views.ts";

/** A kind registered on the page only, for `KindMake`: its make step asks a title. */
const Poster = listsProbePlugin.thing("poster", {
	version: 1,
	ticks: { read: { label: { namespace: listsProbePlugin.name, key: "read", params: [] }, atLeast: "viewer" } },
	input: obj({ title: str() }),
});

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, ListsProbe);
	thingPage(self, Poster, {
		title: { namespace: listsProbePlugin.name, key: "poster", params: [] },
		icon: SettingsIcon,
		views: [],
		configuration: true,
		make: { component: PosterMake },
	});
});

/** Poster's make step: missing its title until its button gives one, then ready with it. */
function PosterMake({ onState }: MakeProps<{ title: string }>) {
	const [title, setTitle] = useState<string | undefined>(undefined);
	useMakeState(
		onState,
		() => (title === undefined ? { kind: "missing", line: "No title" } : { kind: "ready", input: { title } }),
		[title],
	);
	return (
		<button type="button" data-poster-make onClick={() => setTitle("made")}>
			Title
		</button>
	);
}

/** The probe the address names. */
function ListsProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	const go = (probe: string) => `/w/${w}?probe=${probe}&w=${w}`;
	return (
		<main data-lists-probe>
			<p data-screen>{useScreenId()}</p>
			<button type="button" data-navigate onClick={() => navigate(go("other"))}>
				navigate
			</button>
			<button type="button" data-redirect onClick={() => redirect(go("replaced"))}>
				redirect
			</button>
			<button type="button" data-go-archived onClick={() => navigate(go("archived"))}>
				archived
			</button>
			<button type="button" data-go-archived-page onClick={() => navigate(`${go("archived")}&screen=pi.page`)}>
				the page's archive list
			</button>
			<button
				type="button"
				data-go-next
				onClick={() =>
					navigate(
						`/w/${w}?${new URLSearchParams({ ...Object.fromEntries(query), probe: query.get("next") ?? "" })}`,
					)
				}
			>
				next
			</button>
			<button
				type="button"
				data-requery
				onClick={() =>
					navigate(
						`/w/${w}?${new URLSearchParams({ ...Object.fromEntries(query), query: query.get("requery") ?? "" })}`,
					)
				}
			>
				requery
			</button>
			<Probe probe={query.get("probe") ?? ""} query={query} w={w} />
		</main>
	);
}

/** One hook's answer, on workspace `w` (each its own component: a probe's hooks never change between renders). */
function Probe({
	probe,
	query,
	w,
}: {
	readonly probe: string;
	readonly query: URLSearchParams;
	readonly w: WorkspaceId;
}) {
	const t = (query.get("t") ?? "") as ThingId;
	switch (probe) {
		case "things":
			return <Things query={query} w={w} />;
		case "managed":
			return <Managed query={query} w={w} />;
		case "children":
			return <Children w={w} />;
		case "archived":
			return <Archived query={query} w={w} />;
		case "people":
			return <People w={w} />;
		case "picker":
			return <Picker query={query} w={w} />;
		case "agents":
			return <Agents query={query} w={w} />;
		case "locate":
			return <Located w={w} t={t} />;
		case "selection":
			return <SelectionProbe query={query} w={w} />;
		case "places":
			return <PlacesProbe w={w} />;
		case "part":
			return (
				<div data-part>
					<ThingPart
						workspace={w}
						thing={t}
						part={(query.get("part") ?? "Settings") as ViewId | "Settings"}
						readOnly={query.has("readOnly")}
					/>
				</div>
			);
		case "make":
			return <Make kind={(query.get("kind") ?? "") as KindName} w={w} />;
		default:
			return null;
	}
}

/** The filters the address sets. */
function filters(query: URLSearchParams): { kind?: ListKind; from?: "here" | "above" } {
	const from = query.get("from");
	return {
		kind: query.get("of") === "documents" ? DocumentKind : undefined,
		from: from === "here" || from === "above" ? from : undefined,
	};
}

/** What a list probe gets: the address's filters, and the workspace. */
type ProbeProps = { readonly query: URLSearchParams; readonly w: WorkspaceId };

function Things({ query, w }: ProbeProps) {
	return <ShownWhole hold={useThings(w, filters(query))} />;
}

function Managed({ query, w }: ProbeProps) {
	return <ShownWhole hold={useManagedThings(w, filters(query))} />;
}

/** The workspace's hold: its state, its `info` and its `children` (watched: the level expanded). */
function Children({ w }: { readonly w: WorkspaceId }) {
	const held = useWorkspace(w, CHILDREN);
	if (held.kind !== "ready") return <p data-answer>{JSON.stringify(held)}</p>;
	const { info, children } = held.held.data;
	const makes = held.held.can.present?.makes === undefined ? "none" : "given";
	return <p data-answer>{JSON.stringify({ kind: "ready", info, makes, children: children.rows })}</p>;
}

/** What the children probe reads: the level expanded. */
const CHILDREN = ["info", "children"] as const;

function Archived({ query, w }: ProbeProps) {
	return <ShownPaged hold={useArchived(w, { screen: query.get("screen") ?? undefined })} />;
}

function People({ w }: { readonly w: WorkspaceId }) {
	return <ShownWhole hold={usePeople(w)} />;
}

function Picker({ query, w }: ProbeProps) {
	// As the address says, unchecked: a case sends a purpose the host refuses (the list's `failed` state).
	const purpose = (query.get("purpose") ?? "people") as "people" | "inviteGroup";
	return <ShownWhole hold={usePicker(w, { purpose })} />;
}

function Agents({ query, w }: ProbeProps) {
	return <ShownPaged hold={useAgentsPicker(w, { query: query.get("query") ?? "" })} />;
}

function SelectionProbe({ query, w }: ProbeProps) {
	return <ShownPaged hold={useSelection(query.has("all") ? Here : Recent, { workspace: w })} />;
}

/**
 * The probe's Selection by place under `w`; it marks the document (`data-saw-empty` on the body) if it ever renders a
 * window told with no row while more follow: what the paged hook must never answer as ready.
 */
function PlacesProbe({ w }: { readonly w: WorkspaceId }) {
	const hold = useSelection(ByPlace, { workspace: w });
	if (hold.kind === "ready" && hold.rows.length === 0 && hold.moreAfter) document.body.dataset.sawEmpty = "";
	return <ShownPaged hold={hold} />;
}

function Located({ w, t }: { readonly w: WorkspaceId; readonly t: ThingId }) {
	return <p data-answer>{JSON.stringify(useLocate({ kind: "thing", workspace: w, thing: t }))}</p>;
}

/** `KindMake` of `kind`, and what its step handed over. */
function Make({ kind, w }: { readonly kind: KindName; readonly w: WorkspaceId }) {
	const [input, setInput] = useState<unknown>(undefined);
	return (
		<div data-make>
			<KindMake
				blocked={false}
				kind={kind}
				onState={(state) => {
					if (state.kind === "ready") setInput(state.input);
				}}
				workspace={w}
			/>
			<p data-ready>{input === undefined ? "" : JSON.stringify(input)}</p>
		</div>
	);
}

/** A whole list hook's answer as JSON. */
function ShownWhole({ hold }: { readonly hold: WholeHold<unknown> }) {
	return <p data-answer>{JSON.stringify(hold)}</p>;
}

/**
 * A paged list hook's `more` and its answer as JSON. The button comes first: below the answer, any reflow of the rows'
 * text between a click's aim and its press would move it.
 */
function ShownPaged({ hold }: { readonly hold: PagedHold<unknown> }) {
	const action = useAction();
	return (
		<>
			{hold.kind === "ready" && (
				<button type="button" data-more onClick={() => action.run((ctx) => hold.more(ctx))}>
					more
				</button>
			)}
			<p data-answer>
				{JSON.stringify(
					hold.kind === "ready" ? { kind: "ready", rows: hold.rows, moreAfter: hold.moreAfter } : hold,
				)}
			</p>
		</>
	);
}
