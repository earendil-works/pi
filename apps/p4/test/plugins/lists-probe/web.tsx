// The things layer's page probe (`lists-page.test.ts`, `thing-part.test.ts`): the page's one slot showing what one
// hook or part answers, chosen by the address's `?probe=` (`things`, `managed`, `linkable`, `children`, `roots`,
// `people`, `picker`, `locate`; `part`: `ThingPart` of thing `t` with `part=`; `make`: `KindMake` of `kind=`), on
// workspace `w`, with the filters the test sets in its params (`of=notes`, `from=above`, `kinds=1`, `query=...`), its
// answer as JSON and a button for `more`; the screen's id (`useScreenId`); buttons that navigate away, replace the
// address in place, and go to a new entry showing the roots again (page-wide with `screen=p4.page`). Test code: plain
// elements.

import { defineFacet, defineThing, defineWorkspace, NotesKind, obj, str } from "@earendil-works/p4/v1";
import {
	KindMake,
	type ListFrom,
	type ListHold,
	type ListOf,
	type MakeProps,
	navigate,
	PageRoot,
	redirect,
	SettingsIcon,
	ThingPart,
	thingPage,
	useAction,
	useChildren,
	useLinkable,
	useLocate,
	useManagedThings,
	usePicker,
	useRoots,
	useRoute,
	useScreenId,
	useThings,
	useWorkspacePeople,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";

/** Two workspace kinds for `useChildren`'s `kinds` (declared, never served: only their names are sent). */
const Beta = defineWorkspace("lists-probe.beta", { leaf: false, makers: "people", input: obj({}) });
const Alpha = defineWorkspace("lists-probe.alpha", { leaf: false, makers: "people", input: obj({}) });

/** A kind registered on the page only, for `KindMake`: its make step asks a title. */
const Poster = defineThing("lists-probe.poster", {
	version: 1,
	ticks: { read: { label: { namespace: "test", key: "read", params: [] } } },
	input: obj({ title: str() }),
});

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, ListsProbe);
	thingPage(self, Poster, {
		title: { namespace: "test", key: "poster", params: [] },
		Icon: SettingsIcon,
		views: [],
		Make: PosterMake,
	});
});

/** Poster's make step: one button that hands over its input. */
function PosterMake({ onReady }: MakeProps<{ title: string }>) {
	return (
		<button type="button" data-poster-make onClick={() => onReady({ title: "made" })}>
			make
		</button>
	);
}

/** The probe the address names. */
function ListsProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	return (
		<main data-lists-probe>
			<p data-screen>{useScreenId()}</p>
			<button type="button" data-navigate onClick={() => navigate("/w/w?probe=other")}>
				navigate
			</button>
			<button type="button" data-redirect onClick={() => redirect("/w/w?probe=replaced")}>
				redirect
			</button>
			<button type="button" data-go-roots onClick={() => navigate("/w/w?probe=roots")}>
				roots
			</button>
			<button type="button" data-go-roots-page onClick={() => navigate("/w/w?probe=roots&screen=p4.page")}>
				the page's roots
			</button>
			<Probe probe={query.get("probe") ?? ""} query={query} />
		</main>
	);
}

/** One hook's answer. */
function Probe({ probe, query }: { readonly probe: string; readonly query: URLSearchParams }) {
	switch (probe) {
		case "things":
			return <Things query={query} />;
		case "managed":
			return <Managed query={query} />;
		case "linkable":
			return <Linkable query={query} />;
		case "children":
			return <Children query={query} />;
		case "roots":
			return <Roots query={query} />;
		case "people":
			return <People />;
		case "picker":
			return <Picker query={query} />;
		case "locate":
			return <Located />;
		case "part":
			return (
				<div data-part>
					<ThingPart workspace="w" thing="t" part={query.get("part") ?? "Settings"} />
				</div>
			);
		case "make":
			return <Make kind={query.get("kind") ?? ""} />;
		default:
			return null;
	}
}

/** The filters the address sets. */
function filters(query: URLSearchParams): { of?: ListOf; from?: ListFrom } {
	const from = query.get("from");
	return {
		of: query.get("of") === "notes" ? NotesKind : undefined,
		from: from === "here" || from === "above" ? from : undefined,
	};
}

function Things({ query }: { readonly query: URLSearchParams }) {
	return <Shown hold={useThings("w", filters(query))} />;
}

function Managed({ query }: { readonly query: URLSearchParams }) {
	return <Shown hold={useManagedThings("w", filters(query))} />;
}

function Linkable({ query }: { readonly query: URLSearchParams }) {
	return <Shown hold={useLinkable("w", { of: filters(query).of, query: query.get("query") ?? undefined })} />;
}

function Children({ query }: { readonly query: URLSearchParams }) {
	const kinds = query.get("kinds") === "1" ? [Beta, Alpha] : undefined;
	return <Shown hold={useChildren("w", { archived: query.get("archived") === "1", kinds })} />;
}

function Roots({ query }: { readonly query: URLSearchParams }) {
	return <Shown hold={useRoots({ screen: query.get("screen") ?? undefined })} />;
}

function People() {
	return <Shown hold={useWorkspacePeople("w")} />;
}

function Picker({ query }: { readonly query: URLSearchParams }) {
	const purpose = query.get("purpose") === "inviteGroup" ? "inviteGroup" : "party";
	return <Shown hold={usePicker("w", { query: query.get("query") ?? "", purpose })} />;
}

function Located() {
	return <p data-answer>{JSON.stringify(useLocate({ workspace: "w", thing: "t" }))}</p>;
}

/** `KindMake` of `kind`, and what its step handed over. */
function Make({ kind }: { readonly kind: string }) {
	const [input, setInput] = useState<unknown>(undefined);
	return (
		<div data-make>
			<KindMake kind={kind} workspace="w" onReady={setInput} />
			<p data-ready>{input === undefined ? "" : JSON.stringify(input)}</p>
		</div>
	);
}

/** A list hook's answer as JSON, and its `more`. */
function Shown({ hold }: { readonly hold: ListHold<unknown> }) {
	const action = useAction();
	return (
		<>
			<p data-answer>
				{JSON.stringify(
					hold.kind === "ready" ? { kind: "ready", rows: hold.rows, moreAfter: hold.moreAfter } : hold,
				)}
			</p>
			{hold.kind === "ready" && (
				<button type="button" data-more onClick={() => action.run((ctx) => hold.more(ctx))}>
					more
				</button>
			)}
		</>
	);
}
