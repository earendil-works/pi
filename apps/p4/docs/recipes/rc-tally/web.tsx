// The tally plugin on the page: the kind's title, icon, view with its piece, and Settings part; tallies as mentions
// (`@` in a composer) and a composer button that asks to count; the add tool's card in transcripts (keyed by its
// installed name, `acme__tally__tally__add`, as the worker's `agentTool` makes it) and its note entries' renderer; its
// texts.
import { IconButton } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	BuildIcon,
	type ComposerButtonProps,
	composerPart,
	entryRenderer,
	HowToVoteIcon,
	pluginTitle,
	thingMention,
	thingPage,
	toolCard,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { TallyKind, TallyNote, TallyView } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyRoute } from "./tally-route.ts";
import { TallySettings } from "./tally-settings.tsx";
import { TallyScreen } from "./tally-view.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: tallyPlugin.name, title: messages.message("plugin"), Icon: BuildIcon });
	thingPage(self, TallyKind, {
		title: messages.message("kindTitle"),
		Icon: BuildIcon,
		views: [
			{
				view: TallyView,
				title: messages.message("view"),
				area: "main",
				View: TallyScreen,
				route: TallyRoute,
			},
		],
		Settings: TallySettings,
	});
	// Its things in the composer's "Things here", with the kind's title and icon (the generic chip and source).
	thingMention(self, TallyKind, { title: messages.message("kindTitle"), Icon: BuildIcon });
	// A button in the row below the field: it writes a request into the message, where the caret is.
	composerPart(self, { slot: "footer", part: tallyPlugin.id("count-it"), Button: CountIt });
	toolCard(self, agentTool(TallyKind.name, "add"), {
		describe: (call) => ({
			label: {
				kind: "edit",
				verb: messages.message("cardCounted"),
				object: call.args.kind === "object" ? String(call.args.value.tally) : undefined,
			},
		}),
		summary: (count) => ({ message: messages.message("cardCountedTimes", count), count }), // "Counted 3 times"
		hasResult: (call) => (call.status === "done" ? "after" : false),
		Result: ({ call }) => <p>{call.output}</p>,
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
