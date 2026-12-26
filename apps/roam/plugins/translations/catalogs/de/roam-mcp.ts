// German catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "de",
	messages: {
		connectedApps: "Verbundene Apps",
		intro: (days: number) =>
			`Verbinde einen MCP-Client mit einem Arbeitsbereich, damit er dort in deinem Namen handeln kann. Er hat nie mehr Rechte als du. Token laufen ab, wenn sie ${formatNumber(days)} Tage lang nicht verwendet werden.`,
		yourApps: "Deine Apps",
		noApps: "Du hast noch keine Apps verbunden.",
		connectApp: "App verbinden…",
		thisPi: "Dieses Pi",
		allowGuests: "Gästen erlauben, Apps zu verbinden",
		guestPolicy:
			"Ist diese Option aus, können nur Eigentümer Apps verbinden. Bereits verbundene Apps von Gästen pausieren, bis du die Option wieder einschaltest.",
		paused:
			"Ein Eigentümer hat den Gastzugriff deaktiviert. Deine Apps sind pausiert, aber du kannst ihnen weiterhin den Zugriff entziehen.",
		appLimit: (limit: number) =>
			`Entziehe einer App den Zugriff, bevor du eine weitere verbindest. Du kannst bis zu ${formatNumber(limit)} Apps gleichzeitig verbinden.`,
		connectTitle: "App verbinden",
		appName: "Name der App",
		workspace: "Arbeitsbereich",
		chooseWorkspace: "Arbeitsbereich auswählen…",
		searchWorkspaces: "Arbeitsbereiche durchsuchen",
		noWorkspaces: "Keine Arbeitsbereiche verfügbar.",
		noMatches: "Keine Treffer.",
		role: "Höchste Rolle",
		viewer: "Betrachter",
		participant: "Teilnehmer",
		editor: "Bearbeiter",
		admin: "Admin",
		readOnly: "Nur Lesezugriff",
		readOnlyHint: "Änderungen verhindern, auch wenn die Rolle sie erlaubt.",
		descendants: "Untergeordnete Arbeitsbereiche einbeziehen",
		limit: "Gib der App nur die Rechte, die sie braucht. Du siehst ihr Token nur einmal.",
		connect: "Verbinden",
		setup: (name: string) => `${name} einrichten`,
		direct:
			"Verbinde dich über localhost oder eine vertrauenswürdige HTTPS-Verbindung direkt mit diesem Pi. Relays werden nicht unterstützt.",
		instructions:
			"Wähle in deinem MCP-Client „Streamable HTTP“ und verwende diese Server-URL. Gib als Wert für den Header „Authorization“ das Wort „Bearer“ ein, gefolgt von einem Leerzeichen und dem Token.",
		serverUrl: "Server-URL",
		copyUrl: "Server-URL kopieren",
		token: "App-Token",
		copyToken: "Token kopieren",
		copied: "Kopiert",
		copyFailed: "Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn manuell.",
		once: "Speichere das Token vor dem Schließen im Tresor der App. Du kannst es danach nicht mehr anzeigen. Füge es nie in eine URL oder einen Chat ein.",
		done: "Fertig",
		below: (place: string) => `${place} und darunter`,
		roleLimit: (role: string) => `Höchstens ${role}`,
		readLimit: (role: string) => `Höchstens ${role} · Nur Lesezugriff`,
		neverUsed: "Noch nie verwendet",
		lastUsed: (at: number) => `Zuletzt verwendet am ${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `Zugriff für ${name} entziehen`,
		revokeTitle: (name: string) => `Zugriff für „${name}“ entziehen?`,
		revokeHint: "Dieses Token wird ungültig. Bisherige Aktivitäten bleiben hier sichtbar.",
		revoke: "Zugriff entziehen",
		revoked: (name: string) => `Zugriff für ${name} entzogen`,
		activity: "Letzte Aktivitäten",
		noActivity: "Noch keine App-Aktivitäten.",
		started: (at: number) => `Gestartet · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `Abgeschlossen · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `Fehlgeschlagen · ${formatTime(at, WHEN)}`,
		loadMore: "Mehr laden",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
