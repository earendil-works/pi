// The tally plugin on the page: the kind's title, icon, view with its piece, and Settings part; tally__add's card in
// transcripts and its note entries' renderer; its texts.
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, entryRenderer, pluginTitle, thingPage, toolCard } from "@earendil-works/p4/v1/web";
import { TallyKind, TallyNote } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyRoute } from "./tally-route.ts";
import { TallySettings } from "./tally-settings.tsx";
import { TallyView } from "./tally-view.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: tallyPlugin.name, title: messages.message("plugin"), Icon: BuildIcon });
	thingPage(self, TallyKind, {
		title: messages.message("kindTitle"),
		Icon: BuildIcon,
		views: [
			{
				view: tallyPlugin.view("tally"),
				title: messages.message("view"),
				area: "main",
				View: TallyView,
				route: TallyRoute,
			},
		],
		Settings: TallySettings,
	});
	toolCard(self, "tally__add", {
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
