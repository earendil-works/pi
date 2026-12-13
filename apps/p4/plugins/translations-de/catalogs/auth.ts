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
		otherWay: "Auf andere Weise anmelden",
		cancel: "Abbrechen",
		noSignIn: "Bei diesem Anbieter kannst du dich hier nicht anmelden.",
		signIn: "Anmelden",
		doesntWork: "Klappt nicht?",
		pasteEndedOn: "Füge die Adresse ein, auf der du gelandet bist",
		pasteReturn: (address: string) =>
			`Nach der Anmeldung zeigt dein Browser eine Seite, die nicht lädt (${address}). Kopiere die Adresse dieser Seite und füge sie hier ein.`,
		startFailed: "Anmelden konnte nicht starten. Versuche es erneut.",
		chooseMethod: "Wie möchtest du dich anmelden?",
		withBrowser: "Mit dem Browser anmelden",
		pasteCode: "Stattdessen einen Code einfügen",
		codeElsewhere: "Einen Code auf einem anderen Gerät verwenden",
		enterpriseAddress: "Deine GitHub-Enterprise-Adresse. Leer lassen für github.com.",
		pasteProviderCode: (provider: string) => `Melde dich dort an und füge dann den Code ein, den ${provider} zeigt.`,
		pasteAddress:
			"Wenn dein Browser auf einer Seite landet, die sich nicht öffnet, kopiere ihre Adresse und füge sie hier ein.",
		finishing: "Anmelden wird abgeschlossen…",
		waitingForYou: "Warte auf deine Anmeldung…",
		enablingModels: "Deine Modelle werden freigeschaltet…",
		enablingAccess: (provider: string) => `API-Zugang bei ${provider} wird freigeschaltet…`,
		failed: "Anmelden ist fehlgeschlagen.",
		failedTo: (provider: string) => `Anmelden bei ${provider} ist fehlgeschlagen.`,
		failedWith: (why: string) => why,
		failedPiAi: (why: string) => why,
		olderCode:
			"Dieser Code stammt von einem früheren Versuch, dich anzumelden. Versuche es erneut und füge dann den neuen Code ein.",
		olderAddress:
			"Diese Adresse stammt von einem früheren Versuch, dich anzumelden. Versuche es erneut und füge dann die Adresse ein, auf der dein Browser landet.",
		noCode: (provider: string) => `Im Eingefügten war kein Code. Füge den Code ein, den ${provider} zeigt.`,
		noCodeInAddress: (provider: string) =>
			`Diese Adresse enthält keinen Code von ${provider}. Füge die ganze Adresse ein, auf der dein Browser nach der Anmeldung gelandet ist.`,
		wholeAddress: "Füge die ganze Adresse ein, auf der dein Browser gelandet ist.",
		otherAddress:
			"Diese Adresse gehört zu einer anderen Seite. Füge die Adresse ein, auf der dein Browser nach der Anmeldung gelandet ist.",
		portTaken: (provider: string) =>
			`Ein anderer Versuch, dich bei ${provider} anzumelden, wartet auf diesem Pi noch. Schließe ihn ab oder brich ihn ab und versuche es dann erneut.`,
		notEnterprise:
			"Das ist keine GitHub-Enterprise-Adresse. Versuche es erneut mit einer Adresse wie company.ghe.com oder lass das Feld leer.",
		codeRanOut:
			"Der Code ist abgelaufen, bevor du dich angemeldet hast. Versuche es erneut, um einen neuen Code zu bekommen.",
		clockDrift: (provider: string) =>
			`Der Code ist abgelaufen, bevor ${provider} bestätigt hat, dass du dich angemeldet hast. Prüfe die Uhr dieses Pi und melde dich dann erneut an.`,
		declined: (provider: string) => `Anmelden bei ${provider} wurde abgelehnt. Melde dich erneut an.`,
		cancelled: "Anmelden wurde abgebrochen.",
		slowAnswer: (provider: string) => `${provider} hat zu lange nicht geantwortet. Melde dich erneut an.`,
		noCodeSignIn: (provider: string) =>
			`Bei ${provider} kannst du dich hier nicht mit einem Code anmelden. Melde dich stattdessen mit dem Browser an.`,
		noApiKey: (provider: string) =>
			`${provider} hat Pi keinen API-Schlüssel gegeben. Schließe die Einrichtung deines Kontos dort ab und versuche es dann erneut.`,
		notAccepted: (provider: string) => `${provider} hat dich nicht angemeldet. Melde dich erneut an.`,
		notCompleted: (provider: string) => `Anmelden bei ${provider} wurde nicht abgeschlossen. Melde dich erneut an.`,
		refused: (provider: string) => `${provider} hat abgelehnt, dich anzumelden.`,
		notUnderstood: (provider: string) =>
			`${provider} hat so geantwortet, dass Pi es nicht versteht. Versuche es später erneut.`,
		unreachable: (provider: string) =>
			`Pi hat ${provider} nicht erreicht. Prüfe die Verbindung dieses Pi und versuche es dann erneut.`,
		expired: "Anmelden hat zu lange gedauert.",
		stopped: "Anmelden wurde unterbrochen. Melde dich erneut an.",
		noAttempt:
			"Dieser Versuch, dich anzumelden, gehört dir nicht, wurde bereits verwendet oder ist abgelaufen. Melde dich erneut an.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
