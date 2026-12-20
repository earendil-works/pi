// German catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "de",
	messages: {
		kindTitle: "Agent zu Agent",
		tickRead: "Ansehen, welche Agent-zu-Agent-Werkzeuge aktiv sind",
		tickUse: "Den Agenten anderer Sitzungen schreiben, ihre Antworten lesen und sie anhalten",
		tickEdit: "Agent-zu-Agent-Werkzeuge ein- und ausschalten",
		toolsNote:
			"Der Agent einer Sitzung schreibt den Agenten der anderen Sitzungen seines Agentennetzes, liest ihre Antworten " +
			"und hält sie an: den Sitzungen unter dem Ort, ab dem dies gilt. Andere schreiben einer Sitzung nur, wo sie es zulässt.",
		hiddenLine:
			"Hier deaktiviert: Agenten hier und darunter schreiben keiner anderen Sitzung, und keine schreibt ihnen.",
		toolSend: "Anderen Sitzungen schreiben",
		toolSendLine: "Jede Nachricht erlaubt der Sitzung eine Antwort.",
		toolAnswer: "Antworten anderer Sitzungen lesen",
		toolStop: "Die Arbeit anderer Sitzungen anhalten",
		toolList: "Die Sitzungen auflisten, denen er schreiben darf",
		inbox: "Nachrichten anderer Sitzungen",
		inboxOpen: "Von jeder Sitzung seines Agentennetzes",
		inboxReplies: "Nur Antworten auf eigene Nachrichten",
		inboxDefault: "Die Voreinstellung",
		inboxDefaultPrivate: "Die Voreinstellung, solange privat: nur Antworten",
		shareSession: (place: string) =>
			`Wer hier ist, kann über ihren Agenten den anderen Sitzungen im Agentennetz von ${place} schreiben, ihre ` +
			"Antworten lesen und sie anhalten.",
		sharePlace: (place: string) =>
			`Wer hier ist, kann über die Agenten der Sitzungen hier den anderen Sitzungen im Agentennetz von ${place} ` +
			"schreiben, ihre Antworten lesen und sie anhalten.",
		cardSent: "Einer anderen Sitzung geschrieben",
		cardSending: "Schreibt einer anderen Sitzung",
		cardAnswers: "Antworten einer anderen Sitzung gelesen",
		cardReadingAnswers: "Liest die Antworten einer anderen Sitzung",
		cardStopped: "Eine andere Sitzung angehalten",
		cardStopping: "Hält eine andere Sitzung an",
		cardListed: "Die Sitzungen zum Schreiben aufgelistet",
		cardListing: "Listet die Sitzungen zum Schreiben auf",
		cardInboxRead: "Posteingang einer Sitzung gelesen",
		cardInboxReading: "Liest den Posteingang einer Sitzung",
		cardInboxSet: "Posteingang einer Sitzung gesetzt",
		cardInboxSetting: "Setzt den Posteingang einer Sitzung",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
