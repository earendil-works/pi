// The chrome plugin's web facet: the page's root (`PageRoot`, the frame), the components it offers (the workspace
// switcher, the top bar's slot), its texts, and the page's holds it brings: `Me`, the person's roots (the switcher's,
// for the page) and the owner's `control.plugins` (the Plugins chip), held from the page's start for its life.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, PageRoot, pageHold, useMe, useRoots } from "@earendil-works/p4/v1/web";
import { TopBarSlot, WorkspaceSwitcher } from "./contract.web.ts";
import { Frame } from "./frame.tsx";
import { messages } from "./messages.ts";
import { OwnerPluginsHold } from "./plugins-chip.tsx";
import { TopBarSlotPart } from "./top-bar-slot.tsx";
import { PAGE_SCREEN, WorkspaceSwitcherPart } from "./workspace-switcher.tsx";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, Frame);
	self.contribute(Components, [
		componentOf(WorkspaceSwitcher, WorkspaceSwitcherPart),
		componentOf(TopBarSlot, TopBarSlotPart),
	]);
	self.contribute(Translations, messages.translations);
	pageHold(self, MeHold);
	pageHold(self, RootsHold);
	pageHold(self, OwnerPluginsHold);
});

/** Who the person is, held for the page's life (the account menu, the owner's chip, every `useMe`). */
function MeHold() {
	useMe();
	return null;
}

/** The person's topmost workspaces, the switcher's list for the page (`PAGE_SCREEN`), held for its life. */
function RootsHold() {
	useRoots({ screen: PAGE_SCREEN });
	return null;
}
