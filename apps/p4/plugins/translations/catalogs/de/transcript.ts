// German catalog for pi.transcript.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/transcript";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const TOKENS: Intl.NumberFormatOptions = {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 0 };
const KILODOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumFractionDigits: 1,
};
// German's compact notation leaves thousands whole ("128.000"): thousands get "Tsd." here (no-break spaces, as Intl
// writes "1,1 Mio."), millions keep Intl's "Mio.".
const THOUSANDS: Intl.NumberFormatOptions = {
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLAR_THOUSANDS: Intl.NumberFormatOptions = { maximumFractionDigits: 1 };
const LIST = new Intl.ListFormat("de", { type: "conjunction" });
const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const FRACTION: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumSignificantDigits: 2 };
const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
/** Tokens short: 980, 9,3 Tsd., 128 Tsd., 1,1 Mio. */
function shortTokens(count: number): string {
	return count >= 1000 && count < 999_500
		? `${formatNumber(count / 1000, THOUSANDS)}\u00a0Tsd.`
		: formatNumber(count, TOKENS);
}
/** Dollars short from 1.000 $ on: 1,2 Tsd. $, 1,5 Mio. $. */
function shortDollars(amount: number): string {
	return amount < 999_950
		? `${formatNumber(amount / 1000, DOLLAR_THOUSANDS)}\u00a0Tsd.\u00a0$`
		: formatNumber(amount, KILODOLLARS);
}
/** An amount as exact as it is worth reading: "$12.40", "$0.031", "$0.00". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[.!?]$/.test(why) ? why : `${why}.`;
}

export const catalog = {
	namespace: "pi.transcript",
	locale: "de",
	messages: {
		sessionView: "Unterhaltung",
		denied: "Du kannst diese Unterhaltung nicht lesen.",
		missing: "Diese Unterhaltung ist hier nicht vorhanden.",
		messageUnavailable: "Diese Nachricht ist nicht verfügbar.",
		composerUnavailable: "Du kannst hier nicht an diese Unterhaltung senden.",
		loading: "Wird geladen…",
		loadingConversation: "Unterhaltung wird geladen…",
		earlier: "Frühere Nachrichten",
		loadingEarlier: "Frühere Nachrichten werden geladen…",
		start: "Beginn der Unterhaltung",
		gap: "Mehr laden",
		conversationFailed: "Die Unterhaltung konnte nicht geladen werden.",
		revealFailed: "Diese Nachricht konnte nicht geladen werden.",
		findingMessage: "Nachricht wird gesucht…",
		earlierFailed: "Frühere Nachrichten konnten nicht geladen werden.",
		gapFailed: "Diese Nachrichten konnten nicht geladen werden.",
		toEnd: "Zum Ende scrollen",
		copyAnswer: "Antwort kopieren",
		copied: "Kopiert",
		thought: "Nachgedacht",
		note: "Notiz",
		compacted: "Kontext zusammengefasst",
		handoff: "Kontext übergeben",
		viewSummaryLabel: "Kontext zusammengefasst, Zusammenfassung ansehen",
		viewNoteLabel: "Kontext übergeben, Notiz ansehen",
		compactionSummary: "Zusammenfassung",
		handoffNote: "Übergabenotiz",
		summaryTab: (entry: number) => `Zusammenfassung #${entry}`,
		handoffTab: (entry: number) => `Übergabe #${entry}`,
		reset: "Neuer Kontext",
		compacting: "Kontext wird zusammengefasst…",
		cancelCompaction: "Abbrechen",
		cancelCompactionLabel: "Zusammenfassen abbrechen",
		stopped: "Gestoppt",
		answerFailed: "Die Antwort ist fehlgeschlagen",
		runFailed: "Der Lauf endete ohne Antwort",
		pickModel: "Modell auswählen",
		used: (tool: string, count: number) =>
			count === 1 ? `${tool} verwendet` : `${tool} ${formatNumber(count)}-mal verwendet`,
		failures: (count: number) => `${formatNumber(count)} fehlgeschlagen`,
		working: "Arbeitet…",
		thinking: "Denkt nach…",
		steps: (count: number) => (count === 1 ? "1 Schritt" : `${formatNumber(count)} Schritte`),
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)} ms`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1).replace(".", ",")} s`
					: ms < 60_000
						? `${Math.floor(ms / 1000)} s`
						: `${Math.floor(ms / 60_000)} min ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")} s`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`,
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `${tool} wird ausgeführt`,
		statusParked: "Wartet",
		statusError: "Fehlgeschlagen",
		statusInterrupted: "Unterbrochen",
		statusCancelled: "Abgebrochen",
		ranScript: "Ein Skript ausgeführt",
		runningScript: "Ein Skript wird ausgeführt",
		questionAsked: "Agent hat eine Frage gestellt",
		questionAsking: "Agent stellt eine Frage",
		elevationAsked: "Agent hat die Admin-Rolle angefragt",
		elevationAsking: "Agent fragt die Admin-Rolle an",
		elevationDropped: "Agent hat die Admin-Rolle abgegeben",
		elevationDropping: "Agent gibt die Admin-Rolle ab",
		elevationEndedPlain: "Die Admin-Rolle des Agenten ist beendet",
		elevationExpired: (place: string) =>
			`Die Admin-Rolle des Agenten in ${place} ist beendet: Die Zeit ist abgelaufen`,
		elevationTakenBack: (place: string) => `Die Admin-Rolle des Agenten in ${place} wurde zurückgenommen`,
		elevationTakenBackBy: (place: string, by: string) =>
			`${by} hat die Admin-Rolle des Agenten in ${place} zurückgenommen`,
		elevationRemoved: (place: string) =>
			`Die Admin-Rolle des Agenten in ${place} ist beendet: Der Ort wurde gelöscht`,
		thingRequested: "Agent hat ein Ding angefragt",
		thingRequesting: "Agent fragt ein Ding an",
		questionReply: "Antwort auf eine Frage",
		questionResolved: "Frage beantwortet",
		questionDeclined: "Frage abgelehnt",
		questionExpired: "Frage abgelaufen",
		questionClosed: "Frage abgeschlossen",
		requestReply: "Update zur Anfrage",
		requestStatusResolved: "Anfrage erledigt",
		requestStatusDeclined: "Abgelehnt",
		requestStatusExpired: "Abgelaufen",
		requestStatusClosed: "Abgeschlossen",
		answerYes: "Ja",
		answerNo: "Nein",
		answerAllow: "Erlauben",
		settledAnswered: "Beantwortet",
		settledApproved: "Genehmigt",
		ranScripts: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Ein" : "ein"} Skript ausgeführt`
				: `${formatNumber(count)} Skripte ausgeführt`,
		scriptCalls: (count: number, failed: number) =>
			`${count === 1 ? "1 Aufruf" : `${formatNumber(count)} Aufrufe`}${failed === 0 ? "" : `, ${formatNumber(failed)} fehlgeschlagen`}`,
		script: "Skript",
		output: "Ausgabe",
		stepsTitle: "Schritte",
		stepsEmpty: "Wähle in der Unterhaltung einen Lauf des Agenten, um seine Schritte zu sehen.",
		runFurther: "Dieser Lauf liegt weiter zurück in der Unterhaltung.",
		loadEarlier: "Frühere Nachrichten laden",
		runGone: "Dieser Lauf ist nicht in dieser Unterhaltung.",
		detailGroup: "Unterhaltung",
		detail: "Detailgrad",
		detailHint: "Wie viel die Unterhaltung von jeder Antwort zeigt",
		detailLevel: (level: number): string =>
			level === 1 ? "Nur Antworten" : level === 2 ? "Standard" : level === 3 ? "Mit Gedanken" : "Jeder Schritt",
		input: "Eingabe",
		error: "Fehler",
		images: (count: number) => (count === 1 ? "Bild" : "Bilder"),
		noOutput: "Keine Ausgabe.",
		outputNotKept: "Die Ausgabe dieses Aufrufs wird nach seinem Ende nicht aufbewahrt.",
		runningNow: "Wird ausgeführt…",
		copy: "Kopieren",
		message: "Nachricht",
		placeholder: "Nachricht an Pi…",
		placeholderTo: (name: string) => `Nachricht an ${name}…`,
		placeholderChat: "Nachricht an die Personen hier… @Pi fragt Pi",
		chatMode: "Chatmodus",
		chatModeOn: "Chatmodus an: Nachrichten gehen an die Personen hier. Erwähne @Pi, um Pi zu fragen.",
		chatModeOff: "Chatmodus aus: Nachrichten gehen an Pi.",
		chatMessage: "Chat",
		noModelChosen: "Kein Modell ausgewählt",
		chooseModel: "Modell auswählen",
		restoresSubagent: "Beim Senden wird dieser Subagent wiederhergestellt",
		send: "Senden",
		steer: "Steuern",
		queue: "Einreihen",
		sendToPi: "An Pi senden",
		sendToPeople: "An die Personen senden",
		stop: "Stoppen",
		sendCommand: "Nachricht senden",
		queueCommand: "Nachricht einreihen",
		sendOtherCommand: "Im Chatmodus an Pi senden, sonst an die Personen",
		chatModeCommand: "Chatmodus ein- oder ausschalten",
		stopCommand: "Agenten stoppen",
		stopRun: "Lauf stoppen",
		detailCommand: "Detailgrad…",
		compactCommand: "Kontext zusammenfassen…",
		compactTitle: "Eigene Anweisungen für die Zusammenfassung (optional)",
		compactNow: "Jetzt zusammenfassen",
		compactWith: (instructions: string) => `Zusammenfassen mit: ${instructions}`,
		commandsTitle: "Befehle",
		compactHint: "[Anweisungen] · Den Kontext der Sitzung von Hand zusammenfassen",
		close: "Schließen",
		draftNotSaved:
			"Dieser Entwurf kann auf diesem Gerät nicht gespeichert werden: Der Browserspeicher ist voll oder deaktiviert.",
		suggestions: "Vorschläge",
		nothingFound: "Nichts gefunden",
		searching: "Wird gesucht…",
		goInto: "In diesen Ordner wechseln",
		more: "Mehr",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what}: ${warning}`,
		mentionOpensAfter: (what: string) => `, ${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `, ${what}: ${warning}`,
		unavailable: "Pi kann das nicht lesen",
		notRead: "Pi konnte das nicht lesen",
		pasted: "Eingefügt",
		pastedText: "eingefügter Text",
		lines: (count: number) => (count === 1 ? "1 Zeile" : `${formatNumber(count)} Zeilen`),
		quoted: "Zitierte Antwort:",
		quotedShort: "Zitat:",
		quotedResponse: "zitierte Antwort",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, ausgewählt. Drücke ${key}, um es zu entfernen`,
		chipRemoved: (name: string) => `${name} entfernt`,
		quote: "Zitieren",
		upload: "Hochladen",
		uploadedFile: "Datei",
		attach: "Dateien anhängen",
		uploading: (name: string) => `${name} wird hochgeladen`,
		uploadFailedTip: (why: string) => `Hochladen fehlgeschlagen: ${why}`,
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "Wird beim Senden hochgeladen",
		sendingOnce: (files: number) =>
			files === 1
				? "Wird gesendet, sobald die Datei hochgeladen ist"
				: `Wird gesendet, sobald ${formatNumber(files)} Dateien hochgeladen sind`,
		attachNothing: "hier nimmt nichts Dateien an",
		handedUploading: "Dateien werden hochgeladen…",
		handedSending: "Wird gesendet…",
		handedNotSent: "Die Sitzung wurde erstellt, aber diese Nachricht konnte nicht an sie gesendet werden.",
		didntUpload: (failed: readonly { readonly name: string; readonly why: string }[]) =>
			failed.length === 1
				? `${failed[0]?.name} wurde nicht hochgeladen: ${sentence(failed[0]?.why ?? "")}`
				: `${formatNumber(failed.length)} Dateien wurden nicht hochgeladen: ${failed.map(({ name, why }) => `${name} (${why})`).join(", ")}.`,
		retry: "Erneut versuchen",
		retryGone: "das Ziel des Hochladens ist hier nicht mehr verfügbar; hänge die Datei erneut an",
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `Nicht gesendet: Das Hochladen von ${names[0]} begann vor einem Update. Sende die Nachricht, sobald die Datei hochgeladen ist, oder entferne sie.`
				: `Nicht gesendet: Das Hochladen von ${names.join(", ")} begann vor einem Update. Sende die Nachricht, sobald die Dateien hochgeladen sind, oder entferne sie.`,
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `Nicht gesendet: ${names[0]} wurde vor einem Update angehängt. Hänge die Datei erneut an, oder entferne sie.`
				: `Nicht gesendet: ${names.join(", ")} wurden vor einem Update angehängt. Hänge sie erneut an, oder entferne sie.`,
		leftOut: (names: readonly string[], limit: string) =>
			`${names.length === 1 ? "1 Datei wurde" : `${formatNumber(names.length)} Dateien wurden`} nicht angehängt: ${LIST.format(names.map((name) => `${name} ist größer als ${limit}`))}.`,
		dropFiles: "Dateien zum Anhängen ablegen",
		dropMentions: "Zum Erwähnen ablegen",
		modelRefused: (name: string, reason: string) => `${name} wurde nicht ausgewählt: ${reason}`,
		levelRefused: (level: string, reason: string) => `Denkstufe ${level} wurde nicht eingestellt: ${reason}`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Gestern ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)}, ${formatTime(at, CLOCK)}`,
		you: "Du",
		messageRole: "Nachricht",
		someone: "Jemand",
		anAgent: "Agent",
		subagentFailed: (name: string) => `${name} · fehlgeschlagen`,
		openSubagent: (name: string) => `${name} öffnen`,
		subagentStopped: (name: string) => `${name} · gestoppt`,
		showMore: "Mehr anzeigen",
		showLess: "Weniger anzeigen",
		imageOf: (index: number, count: number) => `Bild ${formatNumber(index)} von ${formatNumber(count)}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		pictureFailed: "Das Bild konnte nicht geladen werden.",
		pictureCount: (index: number, count: number) => `${formatNumber(index)} von ${formatNumber(count)}`,
		pictureActions: "Aktionen",
		pictureDownload: "Herunterladen",
		pictureOpen: "In neuem Tab öffnen",
		pathChoose: "Welche davon?",
		pathNotFound: (path: string, folder: string) => `In ${folder} und darunter gibt es nichts namens ${path}.`,
		pathNotThere: (path: string) => `${path} gibt es dort nicht.`,
		pathPartial: "Der Ordner ist groß: Die Suche hat womöglich nicht alles gefunden.",
		itemOpen: (name: string) => `${name} öffnen`,
		itemNotAvailable: "Nicht verfügbar",
		pictureClose: "Schließen",
		picturePrevious: "Vorheriges Bild",
		pictureNext: "Nächstes Bild",
		queuedSteer: "Eingereiht (Steuern)",
		queuedFollowUp: "Eingereiht (Folgenachricht)",
		editQueued: "Bearbeiten",
		cancelQueued: "Abbrechen",
		queuedGone: "Diese Nachricht war nicht mehr eingereiht.",
		contextSize: (size: number | null) => `/${size === null ? "–" : shortTokens(size)}`,
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `Kontext: ${formatNumber(used)} Token`
				: `Kontext: ${formatNumber(used)} von ${formatNumber(size)} Token belegt`,
		contextName: "Kontext",
		contextUnknownName: "Kontext: unbekannt, bis frühere Nachrichten geladen sind",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)} belegt`,
		contextUsed: "Belegt",
		contextFree: "Frei",
		contextOf: (size: number) => `von ${shortTokens(size)}`,
		tokenCount: (count: number) => shortTokens(count),
		cacheFigure: (rate: number | null) => `CH ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null
				? "Cache-Trefferquote: noch keine Anfrage"
				: `Cache-Trefferquote: ${formatNumber(rate, PERCENT)}`,
		cacheName: "Cache-Trefferquote",
		cacheTitle: "Cache-Trefferquote der letzten Anfrage",
		cacheRead: "Aus dem Cache",
		cacheWritten: "In den Cache geschrieben",
		cacheMissed: "Nicht im Cache",
		cacheConversation: "Diese Unterhaltung",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => shortDollars(amount),
		costFigureName: (amount: number) => `Kosten dieser Unterhaltung: ${exactDollars(amount)}`,
		costName: "Kosten",
		costTitle: "Kosten dieser Unterhaltung",
		costInput: "Eingabe",
		costOutput: "Ausgabe",
		costCacheRead: "Cache-Lesezugriffe",
		costCacheWrite: "Cache-Schreibzugriffe",
		costLast: "Letzte Antwort",
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
