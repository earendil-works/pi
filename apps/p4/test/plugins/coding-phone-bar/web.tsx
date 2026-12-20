// A redesign of the window's title bar for the coding app on a phone (test code, the example apps.md gives): the bar
// keeps only the owner's Plugins chip and the title (no sidebar toggle, Inbox or Search, no account, no connection
// status), and a session's title is
// its name over the machine and folder it works in ("This device · /home/anna/p3"). The rail still opens by its swipe.

import { defineFacet, type SessionId } from "@earendil-works/p4/v1";
import { Components, componentOf, useWorkspace } from "@earendil-works/p4/v1/web";
import { TitleBarTitle, TitleBarView, type TitleBarViewProps } from "@earendil-works/p4/v1/web/chrome";
import {
	CodingScreenTitle,
	type CodingScreenTitleProps,
	InboxItem,
	RailToggleItem,
	SearchItem,
} from "@earendil-works/p4/v1/web/coding";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useConversationLocation } from "@earendil-works/p4/v1/web/sessions";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(TitleBarView, PhoneBar, { replaces: true }),
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
	]);
});

/** The built-in bar without the coding app's items, the account and the connection status. */
function PhoneBar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const items = model.items.filter((item) => !CODING_ITEMS.has(item.id ?? ""));
	return <BuiltIn {...model} account={null} connection={null} items={items} />;
}

/** The coding app's title bar items, by their ids. */
const CODING_ITEMS = new Set([RailToggleItem, InboxItem, SearchItem]);

/** A session titled by its name over where it works; anything else as built in. */
function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	return shows.kind === "session" ? <SessionTitle session={shows.session} /> : <BuiltIn shows={shows} />;
}

/** What the session's title reads of it. */
const INFO = ["info"] as const;

/** The session's name, its machine and folder under it (nothing under it while they load). */
function SessionTitle({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, INFO);
	const where = useConversationLocation(session, undefined);
	const machines = useMachines(session);
	const chosen = where.kind === "ready" ? where.chosen : null;
	const machine =
		chosen === null || machines.kind !== "ready"
			? undefined
			: machines.rows.find((row) => row.machine === chosen.machine)?.name;
	return (
		<TitleBarTitle
			subtitle={chosen === null || machine === undefined ? undefined : `${machine} · ${chosen.folder}`}
			title={<span data-test-session-title="">{hold.kind === "ready" ? hold.held.data.info.name : ""}</span>}
		/>
	);
}
