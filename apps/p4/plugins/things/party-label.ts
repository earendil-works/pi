// How the page labels a party a list row names (target §14): the label the server sent, else the page's own words.
// The server sends none only for an agent the reader may not name (the hidden-names rule: "an agent"), so that label,
// in the reader's language, is the page's. And its mark on a row (`usePartyMark`): a person's initial in a circle
// (`PersonInitial`, as who is here shows people), a group's or an agent's icon (`partyIcon`).

import type { Party } from "@earendil-works/p4/v1";
import { thingsMessages as messages } from "@earendil-works/p4/v1";
import { GroupIcon, PersonIcon, SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { type ComponentType, createElement, useCallback, useMemo } from "react";

/** The page's label of a party a row names with `label` (see the file's head). */
export function usePartyLabel(): (party: Party, label: string) => string {
	const named = useMessages(messages).t;
	// Only an agent the reader may not name has no label. One function while the language stays.
	return useCallback((_party, label) => (label !== "" ? label : named("anAgent")), [named]);
}

/** A party's icon: a person's, a group's, an agent's. */
export function partyIcon(party: Party): ComponentType {
	return ICONS[party.kind];
}

/** The parties' icons, by kind. */
const ICONS: Readonly<Record<Party["kind"], ComponentType>> = {
	person: PersonIcon,
	group: GroupIcon,
	agent: SmartToyIcon,
};

/** A party's mark on a row (see the file's head): one component per kind and name, so the row's icon stays mounted. */
export function usePartyMark(party: Party, name: string): ComponentType {
	const kind = party.kind;
	return useMemo(() => (kind === "person" ? () => createElement(PersonInitial, { name }) : ICONS[kind]), [kind, name]);
}
