// German catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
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
		toolsTitle: "Widget-Werkzeuge",
		toolsNote: "Agenten erstellen Widgets für Personen: Diagramme, Formulare, kleine Werkzeuge.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Widget-Werkzeuge.",
		toolRead: "Lesen, wie ein Widget aufgebaut ist",
		toolWrite: "Widgets neu schreiben",
		toolWriteLine: "Ersetzt das ganze Widget durch eine neue Version.",
		toolEdit: "Widgets bearbeiten",
		toolEditLine: "Eine neue Version, in der Teile geändert sind.",
		toolState: "Gespeicherte Daten lesen",
		toolStateLine: "Was Personen in einem Widget eingegeben oder getan haben.",
		toolChangeState: "Gespeicherte Daten ändern",
		toolErrors: "Sehen, was in einem Widget schiefgeht",
		toolFrames: "Sehen, wer ein Widget geöffnet hat",
		toolRun: "Code in geöffneten Widgets ausführen",
		toolRunLine: "Läuft auf dem Bildschirm aller, die das Widget geöffnet haben.",
		toolMake: "Widgets erstellen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
