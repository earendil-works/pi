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
		noVersion: "This version of the widget doesn't exist.",
		noSignIn: "Sign in to open this widget.",
		editNotFound: "A replacement's text isn't in the widget.",
		editNotUnique: "A replacement's text is in the widget more than once.",
		editEmpty: "The changes would leave the widget empty.",
		tooLarge: "The widget would be larger than 2 MiB. Shorten its HTML and try again.",
		stateRefused: "The widget tried an invalid change to its state, so nothing was saved.",
		stateTooLarge: "The widget's state would be larger than 1 MiB, so nothing was saved.",
	},
});
