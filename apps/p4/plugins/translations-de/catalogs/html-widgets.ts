// German catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "de",
	messages: {
		plugin: "HTML-Widgets",
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		tickSource: "Quelltext lesen",
		loading: "Wird geladen…",
		frameTitle: "Das Widget",
		version: (version: number) => `Version ${version}`,
		newest: "Neueste",
		errors: (count: number) => (count === 1 ? "1 Fehler" : `${count} Fehler`),
		open: "Öffnen",
		cardMade: "Hat ein Widget erstellt",
		cardMaking: "Erstellt ein Widget",
		cardWrote: "Hat ein Widget geschrieben",
		cardWriting: "Schreibt ein Widget",
		cardMadeWidgets: (count: number) => (count === 1 ? "Hat ein Widget erstellt" : `Hat ${count} Widgets erstellt`),
		cardWroteVersions: (count: number) =>
			count === 1 ? "Hat ein Widget geschrieben" : `Hat ${count} Versionen geschrieben`,
		noVersion: "Diese Version des Widgets ist nicht vorhanden.",
		noSignIn: "Zum Öffnen eines Widgets ist eine Anmeldung nötig.",
		editNotFound: "Der zu ersetzende Text ist nicht im Widget.",
		editNotUnique: "Der zu ersetzende Text kommt im Widget mehrmals vor.",
		tooLarge: "Das Widget wäre größer als 2 MiB.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
