// The bubble wrap plugin's web facet: the sheet kind's title and icon, its one view, its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { ShapesIcon, thingPage } from "@earendil-works/p4/v1/web";
import { SheetKind, SheetView } from "./contract.ts";
import { messages } from "./messages.ts";
import { SHEET_READ, SheetScreen } from "./sheet-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, SheetKind, {
		title: messages.message("kindTitle"),
		icon: ShapesIcon,
		views: [
			{ id: SheetView, title: messages.message("view"), area: "main", component: SheetScreen, read: SHEET_READ },
		],
	});
	self.contribute(Translations, messages.translations);
});
