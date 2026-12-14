// German catalog for pi.html-pages.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/html-pages";

export const catalog = {
	namespace: "pi.html-pages",
	locale: "de",
	messages: {
		plugin: "HTML-Seiten",
		kindTitle: "Seite",
		view: "Seite",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		tickSource: "Quelltext lesen",
		loading: "Wird geladen…",
		frameTitle: "Die Seite",
		version: (version: number) => `Version ${version}`,
		newest: "Neueste",
		errors: (count: number) => (count === 1 ? "1 Fehler" : `${count} Fehler`),
		open: "Öffnen",
		cardMade: "Hat eine Seite erstellt",
		cardMaking: "Erstellt eine Seite",
		cardWrote: "Hat eine Seite geschrieben",
		cardWriting: "Schreibt eine Seite",
		cardMadePages: (count: number) => (count === 1 ? "Hat eine Seite erstellt" : `Hat ${count} Seiten erstellt`),
		cardWrotePages: (count: number) =>
			count === 1 ? "Hat eine Seite geschrieben" : `Hat ${count} Versionen geschrieben`,
		noVersion: "Diese Version der Seite ist nicht vorhanden.",
		noSignIn: "Zum Öffnen einer Seite ist eine Anmeldung nötig.",
		editNotFound: "Der zu ersetzende Text ist nicht in der Seite.",
		editNotUnique: "Der zu ersetzende Text kommt in der Seite mehrmals vor.",
		tooLarge: "Die Seite wäre größer als 2 MiB.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
