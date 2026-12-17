// German catalog for pi.sign-in.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/sign-in";

export const catalog = {
	namespace: "pi.sign-in",
	locale: "de",
	messages: {
		owner: "Eigentümer-Link",
		invite: "Einladungslink",
		signingIn: "Anmeldung läuft…",
		linkUsed: "Dieser Link ist aufgebraucht oder abgelaufen.",
		stillSignedIn: (name: string) => `Du bist bereits als ${name} angemeldet.`,
		nextTime: (address: string) => `Öffne Pi beim nächsten Mal unter ${address}: Dieser Browser bleibt angemeldet.`,
		continueToPi: "Weiter zu Pi",
		yourName: "Dein Name",
		yourNameHint: "Der Name, den andere hier sehen.",
		join: "Beitreten",
		refusedInvalid: "Dieser Link ist aufgebraucht oder kein gültiger Einladungslink.",
		refusedExpired: "Dieser Link ist abgelaufen. Bitte die Person, die ihn gesendet hat, um einen neuen.",
		refusedGone: "Der Ort, zu dem dieser Link führt, existiert nicht mehr.",
		refusedInviter:
			"Die Person, die diesen Link erstellt hat, darf hier niemanden mehr einladen. Bitte jemanden dort um einen neuen Link.",
		refusedGroupGone:
			"Die Gruppe, der du über diesen Link beitreten würdest, existiert nicht mehr. Bitte die Person, die ihn gesendet hat, um einen neuen Link.",
		linkFailed: "Etwas ist schiefgegangen. Lade die Seite neu, um es erneut zu versuchen.",
		ownerNotSignedOut: "Eigentümer können hier nicht abgemeldet werden.",
		noAccess: (owner: string) => `Du hast keinen Zugriff auf dieses Pi. Bitte ${owner}, es mit dir zu teilen.`,
		relayedSignInFailed: "Anmeldung bei diesem Pi fehlgeschlagen. Lade neu, um es erneut zu versuchen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
