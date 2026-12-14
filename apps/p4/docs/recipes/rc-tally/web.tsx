// The tally plugin on the page: the kind's title, icon, view with its piece, and Settings part; tallies as mentions
// (`@` in a composer) and a composer button that asks to count; the add tool's card in transcripts (keyed by its
// installed name, `ADD_TOOL`, as nested script calls carry it) and its note entries' renderer; its texts.
import { IconButton } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, HowToVoteIcon, pluginTitle, thingPage, useMessages } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { type ComposerButtonProps, composerPart, entryRenderer, toolCard } from "@earendil-works/p4/v1/web/transcript";
import { ADD_TOOL, TallyKind, TallyNote, TallyView } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyRoute } from "./tally-route.ts";
import { SETTINGS_READ, TallySettings } from "./tally-settings.tsx";
import { TALLY_READ, TallyScreen } from "./tally-view.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: tallyPlugin.name, title: messages.message("plugin"), icon: BuildIcon });
	thingPage(self, TallyKind, {
		title: messages.message("kindTitle"),
		icon: BuildIcon,
		views: [
			{
				id: TallyView,
				title: messages.message("view"),
				area: "main",
				component: TallyScreen,
				route: TallyRoute,
				read: TALLY_READ,
			},
		],
		settings: { component: TallySettings, read: SETTINGS_READ },
	});
	// Its things in the composer's "Things here", with the kind's title and icon (the generic chip and source).
	thingMention(self, TallyKind, { title: messages.message("kindTitle"), icon: BuildIcon });
	// A button in the row below the field: it writes a request into the message, where the caret is.
	composerPart(self, { slot: "footer", part: tallyPlugin.id("count-it"), button: CountIt });
	// Its object names no tally: the arguments hold only its id, which no reader should read ("Counted 01K…"). Its
	// summary says what happened; a result is for something made for the reader (a file, an artifact): none here.
	toolCard(self, ADD_TOOL, {
		describe: () => ({ label: { kind: "edit", verb: messages.message("cardCounted"), object: undefined } }),
		summary: (count) => ({ message: messages.message("cardCountedTimes", count), count }), // "Counted 3 times"
	});
	entryRenderer(self, TallyNote, ({ entry }) => <p>{`${entry.data.from}: ${entry.data.text}`}</p>);
	self.contribute(Translations, messages.translations);
});

/** The composer button: inserts "Count it" and gives the focus back to the text. */
function CountIt({ insert, focus }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	// The composer keeps its focus (and a phone's keyboard) while one of its buttons is pressed.
	return (
		<IconButton
			aria-label={t("countIt")}
			hierarchy="tertiary"
			onClick={() => {
				insert(`${t("countIt")} `);
				focus();
			}}
		>
			<HowToVoteIcon />
		</IconButton>
	);
}
