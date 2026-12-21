// A place on the page: its title and icon, its make form (Private), and what "+ New" recommends in one (documents,
// sessions, places), so the page tests' Team, a place, offers what a workspace holding things offers.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	FolderIcon,
	type MakeProps,
	PrivateChoice,
	Recommended,
	RowList,
	useMakeState,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Place } from "./contract.ts";
import { placesPlugin } from "./plugin.ts";

/** The plugin's texts. */
const messages = placesPlugin.messages({ en: { place: "Place" } });

/** A place's make form: Private, one commit; always ready. */
function PlaceMake({ onState }: MakeProps<{ readonly private?: boolean }>) {
	const [priv, setPrivate] = useState(false);
	useMakeState(onState, () => ({ kind: "ready", input: priv ? { private: true } : {} }), [priv]);
	return (
		<RowList>
			<PrivateChoice checked={priv} onChange={setPrivate} />
		</RowList>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspacePage(self, Place, { title: messages.message("place"), icon: FolderIcon, make: { component: PlaceMake } });
	self.contribute(Recommended, [{ place: Place, kinds: [DocumentKind, SessionWorkspace, Place] }]);
});
