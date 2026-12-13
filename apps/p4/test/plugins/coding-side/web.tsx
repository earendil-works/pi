// The session area's page tests' parts (test code): two side entries of `SessionParts`, a tool card that opens one, and
// one that opens a thing (`thing_open`: with the focus, or without it as the agent's `open` does).
// `notes` has a piece of one segment, a page's name (none: its start, `start`), and buttons that move it: `go` to a
// page (a history step on a desktop), `replace` with another; `other` has no piece. The tool card of `side_open`
// (written by `test/plugins/transcript-answer`'s `call`) opens `notes` at the call's `what` through `useSessionSide`,
// and says so when there is no side pane to open (a session's own view). Both cards' results show in place, right after
// their call: the tests write calls with no answer after them. Both entries count their mounts on the page. The
// controls that open with the focus (`go`, a card's open) carry `PANE_OPENS`, as any open control inside a pane does.

import { defineFacet, type SessionId, type ThingId, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, plugin, type RouteShape } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import {
	SessionParts,
	type SidePartProps,
	sidePart,
	toolCard,
	useSessionSide,
} from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";
import { codingSidePlugin } from "./plugin.ts";

/** The plugin's names on the page: its side entries' tokens. */
const codingSideWeb = plugin(codingSidePlugin.name);

const messages = codingSidePlugin.messages({
	en: { notes: "Notes", other: "Other", opened: "Opened" },
});

/** The notes entry: a page's name. */
const NOTES = codingSideWeb.sidePart<string>("notes");

/** The other entry: no piece. */
const OTHER = codingSideWeb.sidePart<undefined>("other");

/** A page's name: one segment, none at the start. */
const pages: RouteShape<string> = {
	parse: ([page, ...inner]) => (page === "~bad" ? undefined : { value: page ?? "start", inner }),
	format: (page) => (page === "start" ? [] : [page]),
};

declare global {
	interface Window {
		/** How often a side entry of this plugin mounted on the page: a closed pane mounts none. */
		sideEntryMounts?: number;
	}
}

/** Counts the caller's mounts on the page (`window.sideEntryMounts`). */
function useMountCount(): void {
	useEffect(() => {
		window.sideEntryMounts = (window.sideEntryMounts ?? 0) + 1;
	}, []);
}

/** The notes entry: its session, its page, and the moves. */
function NotesPane({ session, route }: SidePartProps<string>) {
	useMountCount();
	return (
		<div data-side-entry="notes" data-side-page={route.value} data-side-session={session}>
			<button {...PANE_OPENS} data-side-go="" onClick={() => route.go(`${route.value}-next`)} type="button">
				go
			</button>
			<button data-side-replace="" onClick={() => route.replace(`${route.value}-again`)} type="button">
				replace
			</button>
		</div>
	);
}

/** The other entry: no piece. */
function OtherPane({ session }: { readonly session: SessionId }) {
	useMountCount();
	return <div data-side-entry="other" data-side-session={session} />;
}

/** The thing card's result: opens the thing `what` with the focus, or without it (the agent's way). */
function ThingResult({ what }: { readonly what: string }) {
	const side = useSessionSide();
	if (side === undefined) return <p data-side-none="" />;
	// The call's `what` is a thing's id the test wrote.
	const thing = what as ThingId;
	return (
		<>
			<button {...PANE_OPENS} data-thing-open={what} onClick={() => side.open(thing)} type="button">
				open
			</button>
			<button data-thing-show={what} onClick={() => side.open(thing, { focus: false })} type="button">
				show
			</button>
		</>
	);
}

/** The card's result: opens the notes at the call's `what`, or says there is no side pane. */
function OpenResult({ what }: { readonly what: string }) {
	const side = useSessionSide();
	if (side === undefined) return <p data-side-none="" />;
	return (
		<button {...PANE_OPENS} data-side-open={what} onClick={() => side.open(NOTES, what)} type="button">
			open
		</button>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: NOTES,
			title: messages.message("notes"),
			icon: DescriptionIcon,
			component: NotesPane,
			route: pages,
		}),
		sidePart({
			token: OTHER,
			title: messages.message("other"),
			icon: DescriptionIcon,
			component: OtherPane,
		}),
	]);
	toolCard(self, "side_open", {
		describe: (call) => ({
			label: {
				kind: "tool",
				verb: messages.message("opened"),
				object: call.args.kind === "object" ? String(call.args.value.what) : undefined,
			},
		}),
		hasResult: () => "inline",
		result: ({ call }) => <OpenResult what={call.args.kind === "object" ? String(call.args.value.what) : ""} />,
	});
	toolCard(self, "thing_open", {
		describe: (call) => ({
			label: {
				kind: "tool",
				verb: messages.message("opened"),
				object: call.args.kind === "object" ? String(call.args.value.what) : undefined,
			},
		}),
		hasResult: () => "inline",
		result: ({ call }) => <ThingResult what={call.args.kind === "object" ? String(call.args.value.what) : ""} />,
	});
	self.contribute(Translations, messages.translations);
});
