// How the page labels a party a list row names (target §14): the label the server sent, else the page's own words. The
// server sends none for an agent the reader may not name (the hidden-names rule: "an agent") and for Who may's fixed
// lines (everyone here, the agents), so a label in the reader's language is the page's.

import type { Party } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { page } from "./page-messages.ts";

/** The page's label of a party a row names with `label` (see the file's head). */
export function usePartyLabel(): (party: Party, label: string) => string {
	const { t } = useMessages(page);
	const named = useMessages(messages).t;
	return (party, label) => {
		if (label !== "") return label;
		switch (party.kind) {
			case "everyone":
				return t("everyoneHere");
			case "agents":
				return t("agents");
			default:
				return named("anAgent");
		}
	};
}
