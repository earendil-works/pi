// German catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "de",
	messages: {
		kindTitle: "Agent zu Agent",
		tickRead: "Ansehen, welche Agent-zu-Agent-Werkzeuge aktiv sind",
		tickUse: "Den Agenten anderer Sitzungen schreiben, ihre Antworten lesen und ihre Arbeit stoppen",
		tickEdit: "Agent-zu-Agent-Werkzeuge ein- und ausschalten",
		toolsNote:
			"Der Agent einer Sitzung kann den Agenten anderer Sitzungen in seinem Agentennetz schreiben, ihre Antworten lesen und ihre Arbeit stoppen. Zum Agentennetz gehören die Sitzungen unter dem Ort, ab dem dies gilt. Jede Sitzung legt fest, welche Sitzungen ihr schreiben dürfen.",
		hiddenLine:
			"Hier deaktiviert: Agenten hier und darunter können keiner anderen Sitzung schreiben, und keine Sitzung kann ihnen schreiben.",
		toolSend: "Anderen Sitzungen schreiben",
		toolSendLine: "Auf jede Nachricht darf die Sitzung einmal antworten.",
		toolAnswer: "Antworten anderer Sitzungen lesen",
		toolStop: "Die Arbeit anderer Sitzungen stoppen",
		toolList: "Sitzungen zum Anschreiben auflisten",
		inbox: "Nachrichten anderer Sitzungen",
		inboxOpen: "Von jeder Sitzung ihres Agentennetzes",
		inboxReplies: "Nur Antworten auf eigene Nachrichten",
		inboxDefault: "Standard",
		inboxDefaultPrivate: "Standard für eine private Sitzung",
		shareSession: (place: string) =>
			`Personen hier können über den Agenten dieser Sitzung den anderen Sitzungen im Agentennetz von ${place} schreiben, ihre Antworten lesen und ihre Arbeit stoppen.`,
		sharePlace: (place: string) =>
			`Personen hier können über die Agenten der Sitzungen hier den anderen Sitzungen im Agentennetz von ${place} schreiben, ihre Antworten lesen und ihre Arbeit stoppen.`,
		cardSent: "Einer anderen Sitzung geschrieben",
		cardSending: "Schreibt einer anderen Sitzung",
		cardAnswers: "Antworten einer anderen Sitzung gelesen",
		cardReadingAnswers: "Liest die Antworten einer anderen Sitzung",
		cardStopped: "Eine andere Sitzung gestoppt",
		cardStopping: "Stoppt eine andere Sitzung",
		cardListed: "Erreichbare Sitzungen aufgelistet",
		cardListing: "Listet erreichbare Sitzungen auf",
		cardInboxRead: "Nachrichtenempfang einer Sitzung abgefragt",
		cardInboxReading: "Fragt den Nachrichtenempfang einer Sitzung ab",
		cardInboxSet: "Nachrichtenempfang einer Sitzung festgelegt",
		cardInboxSetting: "Legt den Nachrichtenempfang einer Sitzung fest",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
