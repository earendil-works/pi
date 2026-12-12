// German catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "de",
	messages: {
		method: "Anmeldemethode",
		openProvider: (provider: string) => `${provider} zur Anmeldung öffnen`,
		deviceCode: "Dein Code",
		copy: "Kopieren",
		copied: "Kopiert",
		submit: "Weiter",
		show: "Anzeigen",
		hide: "Ausblenden",
		working: "Anmeldung läuft…",
		done: "Angemeldet",
		tryAgain: "Erneut versuchen",
		cancel: "Abbrechen",
		noSignIn: "Für diesen Anbieter gibt es hier keine Anmeldung.",
		chooseMethod: "Wie möchtest du dich anmelden?",
		withBrowser: "Mit dem Browser anmelden",
		pasteCode: "Stattdessen einen Code einfügen",
		codeElsewhere: "Einen Code auf einem anderen Gerät verwenden",
		enterpriseAddress: "Deine GitHub-Enterprise-Adresse. Leer lassen für github.com.",
		pasteProviderCode: (provider: string) => `Füge den Code ein, den ${provider} nach der Anmeldung zeigt.`,
		pasteAddress:
			"Wenn dein Browser auf einer Seite landet, die sich nicht öffnet, kopiere ihre Adresse und füge sie hier ein.",
		copyProviderCode: (provider: string) => `Melde dich dort an und kopiere dann den Code, den ${provider} zeigt.`,
		signInThere: (provider: string) => `Melde dich auf der Seite von ${provider} an.`,
		finishing: "Anmeldung wird abgeschlossen…",
		waitingForYou: "Warte auf deine Anmeldung…",
		enablingModels: "Deine Modelle werden freigeschaltet…",
		enablingAccess: (provider: string) => `API-Zugang bei ${provider} wird freigeschaltet…`,
		failed: "Die Anmeldung ist fehlgeschlagen.",
		failedWith: (why: string) => why,
		olderCode: (provider: string) =>
			`Dieser Code gehört zu einer älteren Anmeldung. Öffne ${provider} erneut und füge den neuen Code ein.`,
		noCode: (provider: string) => `Im Eingefügten war kein Code. Füge den Code ein, den ${provider} zeigt.`,
		wholeAddress: "Füge die ganze Adresse ein, auf der dein Browser gelandet ist.",
		otherAddress:
			"Diese Adresse gehört zu einer anderen Seite. Füge die Adresse ein, auf der dein Browser nach der Anmeldung gelandet ist.",
		portTaken: (provider: string) =>
			`Eine andere Anmeldung bei ${provider} wartet auf diesem Rechner noch. Schließe sie ab oder brich sie ab und versuche es dann erneut.`,
		notEnterprise:
			"Das ist keine GitHub-Enterprise-Adresse. Versuche es erneut mit einer Adresse wie company.ghe.com oder lass das Feld leer.",
		codeRanOut:
			"Der Code ist abgelaufen, bevor du dich angemeldet hast. Versuche es erneut, um einen neuen Code zu bekommen.",
		clockDrift: (provider: string) =>
			`Der Code ist abgelaufen, bevor ${provider} die Anmeldung bestätigt hat. Prüfe die Uhr dieses Rechners und versuche es dann erneut.`,
		declined: (provider: string) => `Die Anmeldung wurde bei ${provider} abgelehnt. Versuche es erneut.`,
		cancelled: "Die Anmeldung wurde abgebrochen.",
		slowAnswer: (provider: string) => `${provider} hat zu lange nicht geantwortet. Versuche es erneut.`,
		noReturn: (provider: string) => `Die Anmeldung ist von ${provider} nicht zurückgekommen. Versuche es erneut.`,
		noCodeSignIn: (provider: string) =>
			`${provider} bietet hier keine Anmeldung mit Code an. Melde dich stattdessen mit dem Browser an.`,
		noApiKey: (provider: string) =>
			`${provider} hat Pi keinen API-Schlüssel gegeben. Schließe die Einrichtung deines Kontos dort ab und versuche es dann erneut.`,
		notAccepted: (provider: string) => `${provider} hat die Anmeldung nicht angenommen. Versuche es erneut.`,
		notCompleted: (provider: string) => `${provider} hat die Anmeldung nicht abgeschlossen. Versuche es erneut.`,
		notStarted: (provider: string) =>
			`${provider} konnte die Anmeldung nicht starten oder abschließen. Versuche es später erneut.`,
		refused: (provider: string) => `${provider} hat die Anmeldung abgelehnt.`,
		notUnderstood: (provider: string) =>
			`${provider} hat so geantwortet, dass Pi es nicht versteht. Versuche es später erneut.`,
		unreachable: (provider: string) =>
			`Pi hat ${provider} nicht erreicht. Prüfe die Verbindung dieses Rechners und versuche es dann erneut.`,
		expired: "Die Anmeldung hat zu lange gedauert.",
		stopped: "Die Anmeldung wurde unterbrochen. Starte sie erneut.",
		noAttempt: "Diese Anmeldung gehört dir nicht, wurde bereits verwendet oder ist abgelaufen. Melde dich erneut an.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
