// Message search is a page-level command. Only the page opened by a pick holds SessionSearch.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ChatBubbleIcon,
	type Command,
	command,
	pageHold,
	useCommand,
	useComponent,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { MessageResults } from "./message-results.tsx";
import { messages } from "./messages.ts";
import { searchPlugin } from "./plugin.ts";

const SearchMessages: Command = {
	id: searchPlugin.id("messages"),
	title: messages.message("searchMessages"),
	icon: ChatBubbleIcon,
	forQuery: {
		title: (query) => messages.message("searchMessagesFor", query),
		placeholder: messages.message("messagePlaceholder"),
	},
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	command(self, SearchMessages);
	pageHold(self, function SearchCommandsHold() {
		const link = useComponent(TranscriptEntryLink);
		useCommand(SearchMessages, link ? () => ({ page: <MessageResults /> }) : undefined);
		return null;
	});
});
