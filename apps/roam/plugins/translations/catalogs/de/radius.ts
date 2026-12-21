// German catalog for pi.radius.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/radius";

const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.radius",
	locale: "de",
	messages: {
		plugin: "Radius",
		connectionTitle: "Verbindung",
		radiusMachine: "Radius-Rechner",
		tickManage: "Verwalten",
		tickEdit: "Bearbeiten",
		signedOutHint:
			"Melde dieses Pi bei Radius an, um Radius-Modelle, -Werkzeuge, -Rechner und den Fernzugriff zu nutzen. Radius stellt deiner Organisation die Nutzung in Rechnung.",
		signIn: "Bei Radius anmelden",
		signingIn: "Wird bei Radius angemeldet…",
		signedInAs: "Angemeldet als",
		lastSignedInAs: "Zuletzt angemeldet als",
		sessionEnded: "Melde dich erneut bei Radius an: Deine Anmeldung ist abgelaufen.",
		otherAccount: "Das Radius-Konto hat sich geändert. Melde dich erneut an.",
		apiKey: "Melde dich per Browser oder Code an; ein API-Schlüssel kann hier nicht verwendet werden.",
		signInEnded: "Diese Anmeldung wurde schon verwendet oder ist abgelaufen. Melde dich erneut an.",
		otherGateway: "Radius hat sich für dieses Pi geändert. Melde dich erneut an.",
		signOut: "Von Radius abmelden",
		signOutTitle: "Dieses Pi von Radius abmelden?",
		signOutHint:
			"Radius-Modelle, -Werkzeuge, -Rechner und der Fernzugriff funktionieren erst wieder, wenn du dich erneut anmeldest. Modellanbieter mit eigener Anmeldung funktionieren weiter.",
		signOutConfirm: "Abmelden",
		turnOnRemote: "Fernzugriff einschalten",
		remoteDeviceOpen: "Öffne dieses Pi auf dem anderen Gerät in Radius und melde dich dort bei Radius an.",
		remoteAddressLabel: "Dieses Pi in Radius",
		remoteAddressQr: "Dieses Pi in Radius als QR-Code",
		profileLabel: "Radius",
		profileLinked: "Verknüpft",
		profileAccount: "Kontoeinstellungen",
		openSettings: "Global → Radius-Verbindung öffnen",
		cancel: "Abbrechen",
		userIn: (user: string, organization: string) => `${user} (${organization})`,
		details: "Details",
		copied: "Kopiert",
		copy: "Kopieren",
		copyCommand: "Befehl kopieren",
		ownerOnly: "Nur ein Eigentümer dieses Pi kann es bei Radius anmelden.",
		ownerOnlyMachines:
			"Nur ein Eigentümer dieses Pi kann Rechner bei Radius hinzufügen oder ändern, welche davon in Pi erscheinen.",
		notSignedIn:
			"Dieses Pi ist nicht bei Radius angemeldet. Ein Eigentümer meldet es unter Global → Radius-Verbindung an.",
		accountFailed:
			"Dein Radius-Konto hat den Zugriff dieses Pi abgelehnt. Melde dich unter Global → Radius-Verbindung erneut an.",
		unreachable: "Radius ist von diesem Rechner nicht erreichbar. Prüfe das Netzwerk.",
		radiusFailed: "Radius konnte das gerade nicht ausführen. Die Details zeigen, was Radius geantwortet hat.",
		machines: "Deine Rechner bei Radius",
		syncSwitch: "Meine Radius-Rechner in Pi anzeigen",
		syncHint:
			"Jeder Rechner erscheint automatisch in Pi und verschwindet, wenn er Radius verlässt. Ein in Pi gelöschter Rechner bleibt entfernt, bis du ihn hier wieder hinzufügst.",
		modelsAndTools: "Modelle und Werkzeuge",
		modelsSwitch: "Radius-Modelle zu Pi hinzufügen",
		modelsHint: "Fügt einen Modellanbieter hinzu, der die Radius-Anmeldung dieses Pi nutzt.",
		ownerOnlyModels: "Nur ein Eigentümer dieses Pi kann Radius-Modelle ein- oder ausschalten.",
		modelsTitle: "Modelle",
		modelsSignedIn: "Über Global → Radius-Verbindung angemeldet",
		modelsSignedOut: "Global → Radius-Verbindung braucht eine Anmeldung",
		modelsSignIn: "Radius-Modelle nutzen die Anmeldung dieses Pi: Melde es unter Global → Radius-Verbindung an.",
		modelsOff: "Die Radius-Modelle sind für dieses Pi ausgeschaltet.",
		accountPolicyApplying:
			"Die Geräterichtlinie für das Radius-Konto dieses Pi wird angewendet. Versuche es gleich erneut.",
		modelsUnlisted: "Die Radius-Modelle lassen sich gerade nicht auflisten.",
		toolsSwitch: "Radius-Werkzeuge zu Pi hinzufügen",
		toolsHint: "Fügt den MCP-Server radius hinzu, damit Agenten mit dieser Anmeldung Radius-Werkzeuge nutzen können.",
		integrationHint:
			"Wenn du einen Schalter ausschaltest, wird der zugehörige Anbieter oder Server gelöscht. Löschst du ihn, schaltet sich auch sein Schalter aus.",
		ownerOnlyTools: "Nur ein Eigentümer dieses Pi kann ändern, ob es Radius-Werkzeuge in Pi gibt.",
		mcpSource: "das Radius-Konto dieses Pi",
		mcpSignedOut:
			"Dieses Pi ist nicht bei Radius angemeldet. Ein Eigentümer meldet es unter Global → Radius-Verbindung an.",
		noMachines: "Noch keine Rechner bei Radius.",
		listing: "Rechner werden bei Radius abgefragt…",
		online: "Online",
		offline: "Offline",
		unknown: "Unbekannt",
		lastSeen: (at: string) => `Zuletzt gesehen am ${formatTime(at, MOMENT)}`,
		inPi: "In Pi",
		deletedByHand: "In Pi gelöscht",
		notInPi: "Noch nicht in Pi",
		addBack: "Wieder hinzufügen",
		addToPi: "Zu Pi hinzufügen",
		addMachine: "Rechner hinzufügen",
		addHint:
			"Führe einen dieser Befehle auf dem Rechner aus, den du hinzufügen möchtest. Er installiert den Radius-Agenten (pi-env), der den Rechner mit Radius verbindet. Danach erscheint der Rechner hier unter deinen Rechnern und, solange der Schalter eingeschaltet ist, automatisch in Pi.",
		asking: "Code wird bei Radius angefragt…",
		expires: (at: string) => `Der Code ist einmalig bis ${formatTime(at, MOMENT)} gültig.`,
		shell: "macOS und Linux",
		powershell: "Windows (PowerShell, experimentell)",
		newCode: "Neuer Code",
		machine: "Rechner",
		machineId: "Radius-ID",
		copyMachineId: "Radius-ID kopieren",
		removeNamed: (name: string) => `„${name}“ aus Radius entfernen?`,
		atRadius: "Bei Radius",
		gone: "Nicht mehr bei Radius aufgeführt",
		ready: "Bereit",
		unavailable: "Nicht verfügbar",
		remove: "Aus Radius entfernen",
		removeTitle: "Diesen Rechner aus Radius entfernen?",
		removeHint:
			"Radius vergisst den Rechner und trennt seinen Agenten. Kein Pi erreicht ihn, bis er erneut hinzugefügt wird. Ist die Rechnersynchronisierung eingeschaltet, entfernt Pi ihn auch hier.",
		removeConfirm: "Entfernen",
		removed: "Aus Radius entfernt.",
		notListed: "Dieser Rechner gehört momentan nicht zu deinen Rechnern bei Radius.",
		isThisDevice: "Dieser Rechner ist dieses Gerät. In Pi heißt er „Dieses Gerät“.",
		thisDevice: "Dieses Gerät",
		deviceSwitch: "Dieses Gerät zu Radius hinzufügen",
		deviceHint:
			"Installiert den Radius-Agenten (pi-env) auf diesem Gerät, damit es einer deiner Rechner bei Radius ist und deine anderen Pis es erreichen. Ausschalten entfernt es aus Radius.",
		deviceSignedOut:
			"Melde dieses Pi unter Global → Radius-Verbindung bei Radius an, um dieses Gerät zu Radius hinzuzufügen.",
		deviceStopped: "Läuft nicht",
		deviceByHand: "Von Hand installiert",
		deviceManagedBy: (manager: string) => `Verwaltet von ${manager}`,
		deviceManagedByCommand: "Verwaltet vom Befehl pi-roam",
		deviceManage: (app: string) => `${app} den Agenten ausführen lassen`,
		deviceLoginItemOff: (app: string) =>
			`Das Hintergrundobjekt von ${app} ist aus, daher ist dieses Gerät nicht erreichbar. Schalte es in Systemeinstellungen › Allgemein › Anmeldeobjekte & Erweiterungen ein.`,
		deviceLoginItemsOpen: "Anmeldeobjekte & Erweiterungen öffnen",
		deviceManageHint:
			"Der Agent läuft dann als die App, die dieses Pi gestartet hat: Das System fragt im Namen der App nach Zugriff, und was du der App erlaubt hast, gilt auch für den Agenten. Seine Verbindung zu Radius bleibt, wie sie ist.",
		deviceVersion: (version: string) => `pi-env ${version}`,
		deviceOther: (gateway: string) =>
			`Der Radius-Agent dieses Geräts ist mit einem anderen Radius-Konto oder Radius verbunden (${gateway}). Ersetze ihn, um das Konto dieses Pi zu nutzen.`,
		deviceOtherNamed: (name: string, gateway: string) =>
			`Der Radius-Agent dieses Geräts ist als „${name}“ mit einem anderen Radius-Konto oder Radius verbunden (${gateway}). Ersetze ihn, um das Konto dieses Pi zu nutzen.`,
		deviceReplace: "Durch das Konto dieses Pi ersetzen",
		deviceReplaceTitle: "Radius-Agenten dieses Geräts ersetzen?",
		deviceReplaceHint:
			"Pi entfernt den Agenten des anderen Kontos (auch aus Radius, wo das geht) und fügt dieses Gerät mit dem Konto dieses Pi hinzu. Sitzungen anderer Pis auf diesem Gerät werden gestoppt.",
		deviceReplaceConfirm: "Ersetzen",
		deviceRemoveTitle: "Dieses Gerät aus Radius entfernen?",
		deviceRemoveHint:
			"Sein Radius-Agent wurde von Hand installiert. Pi entfernt dieses Gerät aus Radius und deinstalliert den Agenten. Sitzungen anderer Pis auf diesem Gerät werden gestoppt.",
		deviceRemoveConfirm: "Entfernen",
		deviceRevoked:
			"Dieses Gerät wurde bei Radius entfernt. Sein von Hand installierter Agent bleibt, wie er ist. Schalte dies ein, um das Gerät wieder hinzuzufügen, oder deinstalliere den Agenten.",
		deviceRevokedBy: (manager: string) =>
			`Dieses Gerät wurde bei Radius entfernt. Sein Agent wird von ${manager} verwaltet, das ihn beim nächsten Start entfernt. Schalte dies ein, um das Gerät wieder hinzuzufügen.`,
		deviceRevokedByCommand:
			"Dieses Gerät wurde bei Radius entfernt. Sein Agent wird vom Befehl pi-roam verwaltet, dessen Pi ihn beim nächsten Start entfernt. Schalte dies ein, um das Gerät wieder hinzuzufügen.",
		deviceUninstall: "Agenten von diesem Gerät deinstallieren",
		deviceFailed:
			"Der Radius-Agent (pi-env) dieses Geräts ließ sich nicht verwenden. Die Details zeigen, was schiefging.",
		deviceChanged:
			"Der Radius-Agent dieses Geräts hat sich inzwischen geändert. Sieh ihn dir noch einmal an und versuche es dann erneut.",
		ownerOnlyDevice: "Nur ein Eigentümer dieses Pi kann dieses Gerät zu Radius hinzufügen oder dort entfernen.",
		signedInAgain: "Dieses Pi hat sich inzwischen neu bei Radius angemeldet. Versuche es erneut.",
		notAgent: "Nur der Agent einer Sitzung, der auf diesem Rechner arbeitet, darf sich mit ihm verbinden.",
		staleTarget: "Diese Verbindung zum Rechner ist nicht mehr gültig. Frage den Rechner erneut an.",
		machineOffline:
			"Der Rechner ist nicht mit Radius verbunden. Er ist ausgeschaltet oder im Ruhezustand, oder sein pi-env-Agent läuft nicht. Starte ihn und versuche es erneut.",
		machineRemoved: "Der Rechner wurde aus Radius entfernt. Registriere ihn erneut oder lösche ihn in Pi.",
		connectFailed: "Die Verbindung zum Rechner über Radius ist fehlgeschlagen. Die Details zeigen, was schiefging.",
		remote: "Fernzugriff",
		remoteSwitch: "Fernzugriff",
		remoteHint:
			"Öffne dieses Pi über Radius in jedem Browser. Auch Personen, mit denen du Inhalte teilst, können sich verbinden.",
		statusLabel: "Status",
		remoteOff: "Aus",
		remoteConnecting: "Verbindung wird hergestellt…",
		remoteOnline: "Online",
		remoteOffline: "Offline, neuer Versuch läuft",
		remoteOpen: "In Radius öffnen",
		ownerOnlyRemote: "Nur ein Eigentümer dieses Pi kann den Fernzugriff ein- oder ausschalten.",
		remoteName: "Name",
		remoteNameHint: "So nennt Radius dieses Pi. Lass das Feld leer, um den Namen dieses Geräts zu verwenden.",
		remoteNameSave: "Speichern",
		remoteNameLimit: (limit: number) => `Der Name darf höchstens ${formatNumber(limit)} Zeichen lang sein.`,
		ownerOnlyName: "Nur ein Eigentümer dieses Pi kann seinen Namen bei Radius ändern.",
		remoteFailed: "Radius hat dieses Pi abgelehnt. Die Details zeigen, was Radius geantwortet hat.",
		remoteNotEnabled:
			"Radius hat den Fernzugriff für dieses Konto noch nicht freigeschaltet. Frage deine Radius-Administration. Dieses Pi versucht es währenddessen weiter.",
		remoteTaken:
			"Eine andere Kopie dieses Pi ist bei Radius online. Dieses Pi geht online, sobald sie die Verbindung trennt.",
		remoteRateLimited: "Dieses Pi hat zu oft versucht, Radius zu erreichen. Es versucht es in einer Minute erneut.",
		remoteLost: "Dieses Pi hat die Verbindung zu Radius verloren. Es versucht es erneut.",
		remoteSignIn: "Radius",
		forwardsSignedOut:
			"Dieses Pi ist nicht bei Radius angemeldet und kann daher keine Ports weiterleiten. Ein Eigentümer meldet es unter Global → Radius-Verbindung an.",
		forwardsRemoteOff:
			"Der Fernzugriff ist aus, daher können die Ports dieses Geräts nicht weitergeleitet werden. Ein Eigentümer schaltet ihn unter Global → Radius-Verbindung ein.",
		noForward: "Diese Portweiterleitung gibt es nicht mehr.",
		tooManyForwards: (count: number) =>
			`Dieses Gerät hat schon ${formatNumber(count)} Portweiterleitungen. Schließe zuerst eine.`,
		ownPort: (port: number) => `Port ${port} gehört diesem Pi selbst. Er wird nie weitergeleitet.`,
		forwardsFailed:
			"Die Portweiterleitungen des Rechners waren nicht erreichbar. Die Details zeigen, was schiefging.",
		machineNoForwards:
			"Der Radius-Agent (pi-env) dieses Rechners ist zu alt, um Ports weiterzuleiten. Aktualisiere ihn auf dem Rechner.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
