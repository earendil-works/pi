// The HTML widgets plugin's texts people see.

import { htmlWidgetsPlugin } from "./plugin.ts";

/** The HTML widgets plugin's texts, by key. */
export const messages = htmlWidgetsPlugin.messages({
	en: {
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Read",
		tickWrite: "Write",
		tickSource: "Read the source",
		frameTitle: "The widget",
		version: (version: number) => `Version ${version}`,
		newest: "Newest",
		goToNewest: "Go to newest",
		errors: (count: number) => (count === 1 ? "1 error" : `${count} errors`),
		makeHtml: "HTML",
		makeMissing: "Paste the widget's HTML.",
		noVersion: "This version of the widget is not here.",
		noSignIn: "Opening a widget needs a sign-in.",
		editNotFound: "A replacement's text is not in the widget.",
		editNotUnique: "A replacement's text is in the widget more than once.",
		editEmpty: "The changes would leave the widget empty.",
		tooLarge: "The widget would be larger than 2 MiB.",
		stateRefused: "The widget's change of its state is not valid.",
		stateTooLarge: "The widget's state would be larger than 1 MiB.",
	},
});
