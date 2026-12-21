// German catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "de",
	messages: {
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		tickSource: "Quelltext lesen",
		frameTitle: "Das Widget",
		version: (version: number) => `Version ${version}`,
		newest: "Neueste",
		goToNewest: "Zur neuesten Version",
		errors: (count: number) => (count === 1 ? "1 Fehler" : `${formatNumber(count)} Fehler`),
		makeHtml: "HTML",
		makeMissing: "Füge das HTML des Widgets ein.",
		noVersion: "Diese Version des Widgets ist nicht vorhanden.",
		noSignIn: "Zum Öffnen eines Widgets ist eine Anmeldung nötig.",
		editNotFound: "Der zu ersetzende Text ist nicht im Widget.",
		editNotUnique: "Der zu ersetzende Text kommt im Widget mehrmals vor.",
		editEmpty: "Die Änderungen würden das Widget leeren.",
		tooLarge: "Das Widget wäre größer als 2 MiB.",
		stateRefused: "Die Zustandsänderung des Widgets ist ungültig.",
		stateTooLarge: "Der Zustand des Widgets wäre größer als 1 MiB.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
