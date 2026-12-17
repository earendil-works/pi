// The docs plugin on the page: its tools kind's page (`switchesPage`: its switches in Settings) and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon } from "@earendil-works/p4/v1/web";
import { switchesPage } from "@earendil-works/p4/v1/web/harness";
import { DocsToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { DOCS_LIST, DOCS_READ } from "./tool-names.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, DocsToolsKind, {
		title: messages.message("kindTitle"),
		icon: DescriptionIcon,
		tools: [DOCS_LIST, DOCS_READ],
	});
});
