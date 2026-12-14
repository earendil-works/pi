// The HTML pages plugin's texts people see: its ticks' labels, the add dialog's heading, the page view's and the tool
// cards' texts, and the refusals a person can cause. Imported by the kind, the store and every facet that renders.

import { htmlPagesPlugin } from "./plugin.ts";

/** The HTML pages plugin's texts, by key. */
export const messages = htmlPagesPlugin.messages({
	en: {
		plugin: "HTML pages",
		kindTitle: "Page",
		view: "Page",
		tickRead: "Read",
		tickWrite: "Write",
		tickSource: "Read the source",
		loading: "Loading…",
		frameTitle: "The page",
		version: (version: number) => `Version ${version}`,
		newest: "Newest",
		errors: (count: number) => (count === 1 ? "1 error" : `${count} errors`),
		open: "Open",
		cardMade: "Made a page",
		cardMaking: "Making a page",
		cardWrote: "Wrote a page",
		cardWriting: "Writing a page",
		cardMadePages: (count: number) => (count === 1 ? "Made a page" : `Made ${count} pages`),
		cardWrotePages: (count: number) => (count === 1 ? "Wrote a page" : `Wrote ${count} versions`),
		noVersion: "This version of the page is not here.",
		noSignIn: "Opening a page needs a sign-in.",
		editNotFound: "A replacement's text is not in the page.",
		editNotUnique: "A replacement's text is in the page more than once.",
		tooLarge: "The page would be larger than 2 MiB.",
	},
});
