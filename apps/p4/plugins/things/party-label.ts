// How the page labels a party a list row names (target §14): the label the server sent, else the page's own words. The
// server sends none only for an agent the reader may not name (the hidden-names rule: "an agent"), so that label, in the
// reader's language, is the page's. And its icon (`partyIcon`): a person's, a group's, an agent's.

import type { Party } from "@earendil-works/p4/v1";
import { GroupIcon, PersonIcon, SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { messages } from "./messages.ts";

/** The page's label of a party a row names with `label` (see the file's head). */
export function usePartyLabel(): (party: Party, label: string) => string {
	const named = useMessages(messages).t;
	return (_party, label) => {
		if (label !== "") return label;
		// Only an agent the reader may not name has no label.
		return named("anAgent");
	};
}

/** A party's icon: a person's, a group's, an agent's. */
export function partyIcon(party: Party): ComponentType {
	switch (party.kind) {
		case "person":
			return PersonIcon;
		case "group":
			return GroupIcon;
		case "agent":
			return SmartToyIcon;
	}
}
