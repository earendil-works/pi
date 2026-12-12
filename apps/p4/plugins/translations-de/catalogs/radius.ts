// German catalog for pi.radius.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/radius";

export const catalog = {
	namespace: "pi.radius",
	locale: "de",
	messages: {
		plugin: "Radius",
		accountTitle: "Radius",
		radiusMachine: "Radius-Rechner",
		modelProviderTitle: "Radius (Anmeldung dieses Pi)",
		modelProviderConnected: "Angemeldet · über die Radius-Anmeldung dieses Pi",
		modelProviderNotConnected: "Nicht angemeldet: Melde dich zuerst bei Radius an",
		modelProviderModels: "Modelle",
		modelProviderSearch: "Modelle suchen",
		modelProviderNoneFound: "Kein passendes Modell.",
		modelProviderOpenSignIn: "Radius-Anmeldung öffnen",
		tickManage: "Verwalten",
		tickEdit: "Bearbeiten",
		signedOut:
			"Dieses Pi ist nicht bei Radius angemeldet. Melde dich einmal an: Radius-Rechner, Radius-Modelle und Fernzugriff verwenden diese Anmeldung und werden deiner Organisation berechnet.",
		signIn: "Bei Radius anmelden",
		code: "Code",
		approveAt: "Bestätigen unter",
		openRadius: "Radius öffnen",
		codeHint: (when: string) =>
			`Gib den Code bei Radius ein, um dieses Pi anzumelden. Er ist bis ${when} gültig; diese Seite fährt fort, sobald du ihn bestätigst.`,
		ownerSigningIn: "Ein Eigentümer meldet dieses Pi bei Radius an.",
		cancel: "Abbrechen",
		signInHeading: "Anmeldung",
		signedInAs: "Angemeldet als",
		userIn: (user: string, organization: string) => `${user} in ${organization}`,
		gateway: "Radius",
		signInAgainLine: "Radius akzeptiert die Anmeldung dieses Pi nicht mehr: Melde dich erneut an.",
		signInAgain: "Erneut anmelden",
		signOut: "Von Radius abmelden",
		signOutTitle: "Dieses Pi von Radius abmelden?",
		signOutHint:
			"Radius-Rechner werden getrennt und Radius-Modelle antworten nicht mehr, bis dieses Pi erneut angemeldet wird. Die Dinge in Pi bleiben erhalten.",
		signOutConfirm: "Abmelden",
		details: "Details",
		copied: "Kopiert",
		copyCode: "Code kopieren",
		copy: "Kopieren",
		copyCommand: "Befehl kopieren",
		ownerOnly: "Nur ein Eigentümer darf dieses Pi bei Radius anmelden: Die Anmeldung gehört dem Eigentümer.",
		ownerOnlyMachines:
			"Nur ein Eigentümer darf ändern, welche Radius-Rechner in Pi sind: Sie verbinden sich über die Anmeldung des Eigentümers.",
		ownerOnlyModels:
			"Nur ein Eigentümer darf ändern, ob Radius-Modelle in Pi sind: Sie werden der Organisation des Eigentümers berechnet.",
		ownerOnlyProvider:
			"Nur ein Eigentümer darf den Radius-Modellanbieter hinzufügen: Er verwendet die Radius-Anmeldung des Eigentümers.",
		notSignedIn: "Dieses Pi ist nicht bei Radius angemeldet: Ein Eigentümer meldet es über Radius in Pis Dingen an.",
		signInRefused:
			"Radius hat die Anmeldung dieses Pi nicht akzeptiert: Ein Eigentümer meldet es über Radius in Pis Dingen erneut an.",
		denied: "Die Anmeldung wurde bei Radius abgelehnt.",
		expired: "Der Code ist vor der Bestätigung abgelaufen: Melde dich erneut an.",
		unreachable: "Radius ist von diesem Rechner nicht erreichbar: Prüfe das Netzwerk.",
		radiusFailed: "Radius konnte dies momentan nicht ausführen: Die Antwort steht in den Details.",
		noSignInAgain:
			"Dieser Modellanbieter verwendet Pis Radius-Anmeldung: Ein Eigentümer meldet sich über Radius in Pis Dingen an.",
		machines: "Deine Rechner bei Radius",
		syncSwitch: "Meine Radius-Rechner zu Pi hinzufügen",
		syncHint:
			"Jeder Rechner erscheint automatisch in Pi und verschwindet, wenn er Radius verlässt. Ein in Pi gelöschter Rechner bleibt entfernt, bis du ihn hier wieder hinzufügst.",
		models: "Radius-Modelle",
		modelsSwitch: "Radius-Modelle zu Pi hinzufügen",
		modelsHint:
			"Ein Radius-Modellanbieter erscheint in Pi, solange dieses Pi angemeldet ist. Wenn du ihn in Pi löschst, wird dies ausgeschaltet; wenn du dies ausschaltest, wird er gelöscht.",
		tools: "Radius-Werkzeuge",
		toolsSwitch: "Radius-Werkzeuge zu Pi hinzufügen",
		toolsHint:
			"Ein MCP-Server namens radius erscheint in Pi, solange dieses Pi angemeldet ist, damit Agenten die Werkzeuge von Radius mit dieser Anmeldung verwenden können. Wenn du ihn in Pi löschst, wird dies ausgeschaltet; wenn du dies ausschaltest, wird er gelöscht.",
		ownerOnlyTools:
			"Nur ein Eigentümer darf ändern, ob Radius-Werkzeuge in Pi sind: Sie handeln mit der Radius-Anmeldung des Eigentümers.",
		mcpSource: "die Radius-Anmeldung dieses Pi",
		mcpSignedOut: "Dieses Pi ist nicht bei Radius angemeldet: Melde es über Radius in Pis Dingen an.",
		noMachines: "Noch keine Rechner bei Radius: Füge oben einen hinzu.",
		listing: "Rechner werden bei Radius abgefragt…",
		online: "Online",
		offline: "Offline",
		unknown: "Unbekannt",
		lastSeen: (when: string) => `Zuletzt gesehen: ${when}`,
		inPi: "In Pi",
		deletedByHand: "In Pi gelöscht",
		notInPi: "Noch nicht in Pi",
		addBack: "Wieder hinzufügen",
		addToPi: "Zu Pi hinzufügen",
		addMachine: "Rechner hinzufügen",
		addHint:
			"Führe einen dieser Befehle auf dem Rechner aus, den du hinzufügen möchtest. Er installiert den Radius-Agenten (pi-env), der den Rechner mit Radius verbindet. Danach erscheint er hier in deinen Rechnern und automatisch in Pi, solange der Schalter eingeschaltet ist.",
		asking: "Code wird bei Radius angefragt…",
		expires: (when: string) => `Der Code ist einmalig bis ${when} gültig.`,
		shell: "macOS und Linux",
		powershell: "Windows (PowerShell)",
		newCode: "Neuer Code",
		machine: "Rechner",
		machineId: "Radius-ID",
		atRadius: "Bei Radius",
		gone: "Nicht mehr bei Radius aufgeführt",
		ready: "Bereit",
		unavailable: "Nicht verfügbar",
		remove: "Von Radius entfernen",
		removeTitle: "Diesen Rechner von Radius entfernen?",
		removeHint:
			"Radius vergisst den Rechner und trennt seinen Agenten: Kein Pi erreicht ihn, bis er erneut hinzugefügt wird. Ist der Schalter eingeschaltet, wird er auch aus Pi entfernt.",
		removeConfirm: "Entfernen",
		removed: "Von Radius entfernt.",
		notListed: "Dieser Rechner gehört momentan nicht zu deinen Rechnern bei Radius.",
		notAgent: "Nur der Agent einer Sitzung, der auf diesem Rechner arbeitet, darf sich mit ihm verbinden.",
		staleTarget: "Diese Verbindung zum Rechner ist nicht mehr gültig: Frage den Rechner erneut an.",
		machineOffline:
			"Der Rechner ist nicht mit Radius verbunden: Er ist ausgeschaltet, im Ruhezustand oder sein pi-env-Agent läuft nicht. Starte ihn und versuche es erneut.",
		machineRemoved: "Der Rechner wurde von Radius entfernt: Registriere ihn erneut oder lösche dieses Ding.",
		connectFailed: "Die Verbindung zum Rechner über Radius ist fehlgeschlagen: Die Details enthalten die Ursache.",
		remote: "Fernzugriff",
		remoteSwitch: "Dieses Pi bei Radius registrieren",
		remoteHint:
			"Dieses Pi erscheint in deinen Pis bei Radius, und du öffnest es dort von überall, angemeldet als du. Nur du: Niemand sonst kommt über Radius hinein.",
		remoteStatus: "Verbindung",
		remoteOff: "Aus",
		remoteConnecting: "Verbindet…",
		remoteConnected: "Verbunden",
		remoteRetrying: "Neuer Versuch",
		remoteOpen: "Bei Radius öffnen",
		ownerOnlyRemote:
			"Nur ein Eigentümer darf dieses Pi bei Radius registrieren: Es öffnet das Pi für das Radius-Konto des Eigentümers.",
		remoteFailed: "Radius hat die Verbindung dieses Pi abgelehnt: Die Details enthalten die Antwort.",
		remoteNotEnabled:
			"Radius hat Pis für dieses Konto noch nicht freigeschaltet. Frage deine Radius-Administration; dieses Pi versucht es weiter.",
		remoteTaken:
			"Ein anderes Pi mit dieser Registrierung ist mit Radius verbunden (eine Kopie der Daten dieses Pi?). Dieses Pi verbindet sich, sobald es geht.",
		remoteRateLimited: "Dieses Pi hat sich zu oft mit Radius verbunden. Es versucht es in einer Minute erneut.",
		remoteLost: "Die Verbindung zu Radius ist abgebrochen. Dieses Pi verbindet sich erneut.",
		remoteSignIn: "Radius",
		remoteSigningIn: "Anmeldung…",
		remoteSignInFailed:
			"Radius konnte dich nicht bei diesem Pi anmelden. Lade die Seite neu, um es erneut zu versuchen.",
		forwardsSignedOut:
			"Dieses Pi ist nicht bei Radius angemeldet: Ein Eigentümer meldet es in den Einstellungen des Radius-Dings in Global an, um Ports weiterzuleiten.",
		forwardsRemoteOff:
			"Der Fernzugriff ist aus: Ein Eigentümer schaltet unter Fernzugriff in den Einstellungen des Radius-Dings „Dieses Pi bei Radius registrieren“ ein, um Ports dieses Geräts weiterzuleiten.",
		noForward: "Diese Portweiterleitung gibt es nicht mehr.",
		tooManyForwards: (count: number) => `Dieses Gerät hat schon ${count} Portweiterleitungen: Schließe zuerst eine.`,
		ownPort: (port: number) => `Port ${port} gehört diesem Pi selbst: Er wird nie weitergeleitet.`,
		forwardsFailed: "Die Portweiterleitungen des Rechners waren nicht erreichbar: Die Details sagen, was schiefging.",
		machineNoForwards:
			"Der Radius-Agent (pi-env) dieses Rechners ist zu alt, um Ports weiterzuleiten: Aktualisiere ihn auf dem Rechner.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
