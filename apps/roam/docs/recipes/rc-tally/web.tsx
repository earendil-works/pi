// The tally plugin on the page: the kind's title, icon, view with its piece, and Settings part; tallies as mentions
// (`@` in a composer) and a composer button that asks to count; the add tool's card in transcripts (keyed by its
// installed name, `ADD_TOOL`, as nested script calls carry it) and its note entries' renderer; the tally tools' switches;
// "Count one" in the menu of a tab showing a tally (`tab-item.ts`); its texts.
import { IconButton } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BuildIcon, CheckRow, HowToVoteIcon, pageHold, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { TabMenuActions } from "@earendil-works/pi-roam/v1/web/layout";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	type ComposerButtonProps,
	composerPart,
	entryRenderer,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { ADD_TOOL, TALLY_SWITCHES, TallyKind, TallyNote, TallyToolsKind, TallyView } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { COUNT_ONE, TallyPageHost } from "./tab-item.ts";
import { TallyRoute } from "./tally-route.ts";
import { SETTINGS_READ, TallySettings } from "./tally-settings.tsx";
import { TALLY_READ, TallyScreen } from "./tally-view.tsx";

export default defineFacet((_host, self) => {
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
	// The tally tools under Agent tools: a row per switch, in Settings and in their make form.
	switchesPage(self, TallyToolsKind, {
		title: messages.message("toolsTitle"),
		icon: BuildIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: TALLY_SWITCHES,
		labels: {
			read: { label: messages.message("toolRead") },
			add: { label: messages.message("toolAdd"), line: messages.message("toolAddLine") },
			make: { label: messages.message("toolMake") },
		},
	});
	// Its things in the composer's "Things here", with the kind's title and icon (the generic chip and source).
	thingMention(self, TallyKind, { title: messages.message("kindTitle"), icon: BuildIcon });
	// A button in the row below the field: it writes a request into the message, where the caret is.
	composerPart(self, { slot: "footer", part: tallyPlugin.id("count-it"), component: CountIt });
	// Its object names no tally: the arguments hold only its id, which no reader should read ("Counted 01K…"). Its
	// summary says what happened; a result is for something made for the reader (a file, an artifact): none here.
	toolCard(self, ADD_TOOL, {
		describe: () => ({ kind: "edit", verb: messages.message("cardCounted"), object: undefined }),
		summary: (count) => ({ message: messages.message("cardCountedTimes", count), count }), // "Counted 3 times"
	});
	entryRenderer(self, TallyNote, ({ entry }) => <p>{`${entry.data.from}: ${entry.data.text}`}</p>);
	// An item in a tab's own menu that counts, and the page hold its call gets the page's host from.
	self.contribute(TabMenuActions, [COUNT_ONE]);
	pageHold(self, TallyPageHost);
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
