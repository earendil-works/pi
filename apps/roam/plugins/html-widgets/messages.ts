// The HTML widgets plugin's texts people see.

import { formatBytes } from "@earendil-works/pi-roam/v1";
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
		makeHtml: "HTML",
		makeMissing: "Paste the widget's HTML.",
		noVersion: "This version of the widget isn't here.",
		noSignIn: "Opening a widget needs a sign-in.",
		editNotFound: "A replacement's text isn't in the widget.",
		editNotUnique: "A replacement's text is in the widget more than once.",
		editEmpty: "The changes would leave the widget empty.",
		tooLarge: "The widget would be larger than 2 MiB.",
		stateRefused: "The widget's change of its state isn't valid.",
		stateTooLarge: "The widget's state would be larger than 1 MiB.",
		// The question before a file a widget made is saved (`pi.download`): its name and size show under the text.
		downloadTitle: "Save this file?",
		downloadText: "The widget wants to save a file to your device.",
		downloadSize: (bytes: number) => formatBytes(bytes),
		downloadAct: "Save",
		// The Widget tools' Settings (`switchesPage`): the note, what hiding them means, a row per switch.
		toolsTitle: "Widget tools",
		toolsNote: "Agents make widgets for people: charts, forms, small tools.",
		toolsHidden: "Disabled here: agents here and below get no widget tools.",
		toolRead: "Read how a widget is built",
		toolWrite: "Rewrite widgets",
		toolWriteLine: "Replaces the whole widget with a new version.",
		toolEdit: "Edit widgets",
		toolEditLine: "A new version with parts changed.",
		toolState: "Read saved data",
		toolStateLine: "What people entered or did in a widget.",
		toolChangeState: "Change saved data",
		toolErrors: "See what goes wrong in a widget",
		toolFrames: "See who has a widget open",
		toolRun: "Run code in open widgets",
		toolRunLine: "Runs on the screen of whoever has the widget open.",
		toolMake: "Make widgets",
	},
});
