// The HTML widgets plugin's texts people see.

import { htmlWidgetsPlugin } from "./plugin.ts";

/** The HTML widgets plugin's texts, by key. */
export const messages = htmlWidgetsPlugin.messages({
	en: {
		plugin: "HTML widgets",
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Read",
		tickWrite: "Write",
		tickSource: "Read the source",
		loading: "Loading…",
		frameTitle: "The widget",
		version: (version: number) => `Version ${version}`,
		newest: "Newest",
		errors: (count: number) => (count === 1 ? "1 error" : `${count} errors`),
		open: "Open",
		cardMade: "Made a widget",
		cardMaking: "Making a widget",
		cardWrote: "Wrote a widget",
		cardWriting: "Writing a widget",
		cardMadeWidgets: (count: number) => (count === 1 ? "Made a widget" : `Made ${count} widgets`),
		cardWroteVersions: (count: number) => (count === 1 ? "Wrote a widget" : `Wrote ${count} versions`),
		noVersion: "This version of the widget is not here.",
		noSignIn: "Opening a widget needs a sign-in.",
		editNotFound: "A replacement's text is not in the widget.",
		editNotUnique: "A replacement's text is in the widget more than once.",
		tooLarge: "The widget would be larger than 2 MiB.",
	},
});
