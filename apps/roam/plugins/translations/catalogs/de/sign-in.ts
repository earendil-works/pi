// German catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "de",
	messages: {
		owner: "Eigentümer-Link",
		invite: "Einladungslink",
		link: "Anmeldelink",
		signingIn: "Wird angemeldet…",
		linkUsed: "Dieser Link ist aufgebraucht oder abgelaufen.",
		stillSignedIn: (name: string) => `Du bist bereits als ${name} angemeldet.`,
		nextTime: (address: string) => `Öffne Pi beim nächsten Mal unter ${address}: Dieser Browser bleibt angemeldet.`,
		continueToPi: "Weiter zu Pi",
		yourName: "Dein Name",
		yourNameHint: "Der Name, den andere hier sehen.",
		join: "Beitreten",
		refusedInvalid: "Dieser Link ist aufgebraucht oder kein gültiger Einladungslink.",
		refusedExpired: "Dieser Link ist abgelaufen. Frag die Person, die ihn gesendet hat, nach einem neuen.",
		refusedGone: "Der Ort, zu dem dieser Link führt, existiert nicht mehr.",
		refusedInviter:
			"Die Person, die diesen Link erstellt hat, darf hier niemanden mehr einladen. Frag dort jemanden nach einem neuen Link.",
		refusedGroupGone:
			"Die Gruppe, der du über diesen Link beitreten würdest, existiert nicht mehr. Frag die Person, die ihn gesendet hat, nach einem neuen Link.",
		linkFailed: "Etwas ist schiefgelaufen. Lade die Seite neu, um es erneut zu versuchen.",
		ownerNotSignedOut: "Eigentümer können hier nicht abgemeldet werden.",
		noAccess: (owner: string) => `Du hast keinen Zugriff auf dieses Pi. Frag ${owner} nach Zugriff.`,
		relayedSignInFailed:
			"Die Anmeldung bei diesem Pi hat nicht geklappt. Lade die Seite neu, um es erneut zu versuchen.",
		signInAnotherDevice: "Weiteres Gerät anmelden",
		signInAnotherBrowser: "Weiteren Browser auf diesem Gerät anmelden",
		deviceLinkHint:
			"Ein einmaliger Link meldet einen weiteren Browser oder ein weiteres Gerät als dich an. Öffne ihn dort oder scanne seinen QR-Code.",
		deviceLinkHere:
			"Ein einmaliger Link meldet einen weiteren Browser als dich an, nur auf diesem Gerät: Dieses Pi hat keinen Hostnamen, den andere Geräte erreichen können.",
		newDeviceLink: "Neuen Link erstellen",
		deviceLinkOpen: (until: number) =>
			`Öffne diesen Link vor ${formatTime(until, UNTIL)} auf dem anderen Gerät. Er funktioniert nur einmal; ein neuer Link ersetzt ihn.`,
		deviceLinkLabel: "Anmeldelink",
		deviceLinkQr: "Der Anmeldelink als QR-Code",
		deviceLinkOpenHere: (until: number) =>
			`Öffne diesen Link vor ${formatTime(until, UNTIL)} in einem anderen Browser auf diesem Gerät. Er funktioniert nur einmal; ein neuer Link ersetzt ihn.`,
		deviceLinkExpired: "Der Link ist abgelaufen. Erstelle einen neuen.",
		copy: "Kopieren",
		linkNoAddress:
			"Ein Anmeldelink braucht die eigene Adresse dieses Pi, aber diese Seite wird über ein Relay geladen. Gib dem Pi eine öffentliche Adresse oder erstelle den Link dort, wo Pi läuft.",
		linkNotHere: "Hier kannst du keinen Anmeldelink erstellen. Öffne Pi in einem Browser und erstelle ihn dort.",
		homeScreen: "Home-Bildschirm",
		homeTitle: "Pi zum Home-Bildschirm hinzufügen",
		homeText:
			"Pi bekommt ein eigenes Symbol und öffnet sich ohne den Browser drumherum. Beim ersten Öffnen meldet es sich selbst als du an.",
		homeShow: "Zeig mir, wie",
		homeShare:
			"Tippe auf „Teilen“ (hinter •••, unter iOS 27 hinter ≡ in der Adressleiste), dann auf „Mehr anzeigen“, falls es da ist.",
		homeAdd: "Tippe auf „Zum Home-Bildschirm“. Vielleicht musst du nach unten scrollen.",
		homeConfirm: "Lass „Als Web-App öffnen“ an und tippe auf „Hinzufügen“.",
		homeOpenSoon: "Öffne Pi dann innerhalb eines Tages über das neue Symbol, damit es sich selbst anmelden kann.",
		homeOpenOnceMore: "Öffne Pi dann über das neue Symbol. Dort meldest du dich noch einmal an.",
		homeOldIcon: "Wenn ein älteres Pi-Symbol eine Anmeldung verlangt, kannst du es löschen.",
		homeSignInFirst: "Melde dich zuerst in diesem Browser bei Pi an",
		homeSignInFirstText:
			"Öffne dort, wo du bei Pi angemeldet bist, „Deine Einstellungen“, „Weiteres Gerät anmelden“ und öffne den Link hier. Füge Pi danach zum Home-Bildschirm hinzu.",
		homeSignInFirstOwner: "Auf dem Computer, auf dem Pi läuft, erstellt auch der Befehl pi-roam login so einen Link.",
		homeElsewhere: "Öffne diese Seite auf einem iPhone oder iPad",
		homeElsewhereText: "Dort fügt sie Pi zum Home-Bildschirm hinzu.",
		homeFailed: "Pi hat nicht geantwortet",
		tryAgain: "Erneut versuchen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
