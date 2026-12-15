// The pad on the page: the kind's title and icon, its one view (the text in an editor everyone types into at once,
// read-only for a reader), its texts.
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	DraftIcon,
	ErrorLine,
	TextEditor,
	type ThingViewProps,
	thingPage,
	useCollabText,
	useErrorText,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { PadKind, PadText, PadView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, PadKind, {
		title: messages.message("kindTitle"),
		icon: DraftIcon,
		views: [{ id: PadView, title: messages.message("view"), area: "main", component: PadScreen, read: [] }],
	});
	self.contribute(Translations, messages.translations);
});

/** A pad: its text, open while shown. */
function PadScreen({ held }: ThingViewProps<typeof PadKind, []>) {
	const text = useCollabText(PadText, held.can.read, held.can.write);
	const errorText = useErrorText();
	const { t } = useMessages(messages);
	switch (text.kind) {
		case "none":
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={errorText(text.error)} />;
		case "open":
			return <TextEditor label={t("text")} language="markdown" session={text.session} />;
	}
}
