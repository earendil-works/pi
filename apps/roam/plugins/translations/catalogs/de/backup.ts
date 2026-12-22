// German catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, heute and gestern. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "de",
	messages: {
		kindTitle: "Sicherung",
		tickManage: "Verwalten",
		enabled: "Dieses Pi sichern",
		enabledSoon: "Kommt bald: Sicherungen lassen sich noch nicht einschalten.",
		where: "Speicherort der Sicherungen",
		saveRecoveryKey:
			"Bewahre deinen Wiederherstellungsschlüssel sicher auf; du brauchst ihn, um deine Anmeldungen wiederherzustellen.",
		newPlace:
			"Wählst du einen anderen Ordner oder Rechner, beginnt eine neue Sicherung, und jede Sitzung wird vollständig dorthin hochgeladen.",
		chooseTarget: "Auswählen",
		otherTarget: (type: string) => `Ein Ziel vom Typ ${type}`,
		clear: "Entfernen",
		notYet: "Noch nicht gesichert",
		sessions: "Sitzungen",
		sessionsSynced: "Gesichert",
		sessionsRetrying: "Erneuter Versuch",
		sessionsPaused: "Pausiert",
		sessionsStopped: "Angehalten",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "Gesichert",
		sessionStoppedWhy: (error: string) => `Angehalten: ${error}`,
		piSynced: "Gesichert",
		piStoppedWhy: (error: string) => `Angehalten: ${error}`,
		uploading: "Wird hochgeladen",
		retryingWhy: (error: string) => `Erneuter Versuch: ${error}`,
		pausedOff: "Pausiert: Sicherung ist ausgeschaltet",
		pausedNoTarget: "Pausiert, bis du einen Speicherort für Sicherungen wählst",
		since: (at: number) => `Seit ${formatTime(at, WHEN)}`,
		more: "Weitere Sitzungen",
		aSession: "Eine Sitzung",
		noSession: "Diese Sitzung existiert nicht mehr.",
		targetSuperseded: "Inzwischen wurde ein neuer Speicherort für Sicherungen ausgewählt.",
		policyWaitsForTarget: "Die Sicherung bleibt aus, bis ihr Ziel gültig ist.",
		policyNameOrganization:
			"Gib beim Radius-Ziel die Organisation an. In einer Datei muss es sagen, in wessen Konto gesichert wird.",
		policyMachineByKey: 'Gib den Rechner des Ordners per Schlüssel an: { "thing": "<kind>:<key>" }.',
		policyTargetFailed: "Das Sicherungsziel ließ sich nicht öffnen.",
		folder: "Ein Ordner",
		radius: "Dein Radius-Konto",
		useRadius: "In deinem Radius-Konto sichern",
		radiusSetup: "Melde dich unter Global → Radius-Verbindung an, um hier zu sichern.",
		radiusOwner: "Ein Eigentümer muss sich unter Global → Radius-Verbindung anmelden, um hier zu sichern.",
		restoreWhy: "Ein Pi aus seiner Sicherung wiederherstellen",
		restoreFolder: "Ein Ordner",
		restoreOnMachine:
			"Wähle den Sicherungsordner auf einem der Rechner dieses Pi. Fehlt sein Rechner in der Liste, füge ihn zuerst hinzu.",
		restoreOnlyThisDevice:
			"Nur dieses Gerät ist verbunden. Liegt die Sicherung auf einem anderen Computer, füge ihn zuerst mit „Rechner hinzufügen“ hinzu.",
		restoreMachineReady: "Bereit",
		restoreMachineUnavailable: "Nicht verfügbar",
		restoreAddMachine: "Rechner hinzufügen",
		restoreWhose: "Welches Pi möchtest du wiederherstellen?",
		restoreNone: "Im gewählten Ordner oder Konto liegt keine Sicherung eines Pi.",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "Letzte Sicherung unbekannt"
					: days <= 0
						? `Zuletzt heute um ${formatTime(at, CLOCK)} gesichert`
						: days === 1
							? `Zuletzt gestern um ${formatTime(at, CLOCK)} gesichert`
							: `Zuletzt am ${formatTime(at, WHEN)} gesichert`
			} · ${sessions === 1 ? "1 Sitzung" : `${formatNumber(sessions)} Sitzungen`}`,
		restoreUnnamed: "Ein Pi",
		restoreKey: "Wiederherstellungsschlüssel",
		restoreKeyNote:
			"Optional. Gib den Wiederherstellungsschlüssel des alten Pi ein, damit seine Anmeldungen erhalten bleiben. Ohne ihn meldest du dich bei jedem Dienst erneut an.",
		restoreKeyShow: "Anzeigen",
		restoreKeyHide: "Ausblenden",
		restoreKeyWrong:
			"Dieser Wiederherstellungsschlüssel öffnet die Anmeldungen dieser Sicherung nicht. Prüfe ihn oder lass das Feld leer, um ohne sie wiederherzustellen. Nichts hat sich geändert.",
		restoreBack: "Zurück",
		restoreDone: "Dein Pi wird wiederhergestellt… Diese Seite wird neu geladen, sobald es bereit ist.",
		radiusSignedOut: "Dieses Pi ist nicht bei Radius angemeldet. Melde dich unter Global → Radius-Verbindung an.",
		radiusOtherOrganization:
			"Dieses Pi ist bei einer anderen Radius-Organisation angemeldet als der, in der seine Sicherungen liegen. Melde dich unter Global → Radius-Verbindung bei dieser Organisation an.",
		noTargetType: (type: string) => `Dieses Pi hat kein Sicherungsziel vom Typ ${type}.`,
		badTargetSettings: (reason: string) => `Diese Einstellungen passen nicht zum Sicherungsziel: ${reason}`,
		machineUnavailable: "Der Rechner dieses Ordners ist nicht erreichbar. Prüfe, ob er online ist.",
		folderMissing: (path: string) =>
			`Der Ordner ${path} wurde nicht gefunden. Prüfe, ob sein Laufwerk oder seine Netzwerkfreigabe verbunden ist.`,
		notAFolder: (path: string) => `${path} ist kein Ordner.`,
		noAccess: (path: string) => `Pi darf nicht in ${path} schreiben. Wähle einen anderen Ordner.`,
		notAbsolute: (path: string) =>
			`${path} ist kein vollständiger Pfad. Gib einen ein, der mit / beginnt (unter Windows mit einem Laufwerk, etwa C:\\).`,
		insidePiData: "Wähle einen Ordner außerhalb des eigenen Datenordners von Pi.",
		noTarget: "Wähle zuerst einen Speicherort für Sicherungen.",
		notNewPi: "Dieses Pi hat schon Sitzungen. Eine Sicherung lässt sich nur in ein neues Pi wiederherstellen.",
		noBackupThere: (device: string) => `Hier liegt keine Sicherung von ${device}.`,
		restoring: "Eine Wiederherstellung läuft bereits.",
		uploadFailed: "Das Hochladen ist fehlgeschlagen.",
		stoppedDiverged:
			"Ein anderes Pi hat diese Sitzung zuerst geändert, daher passt ihre Sicherung nicht mehr zu dieser Sitzung.",
		stoppedBehind: "Die Sicherung enthält Änderungen, die dieser Sitzung fehlen.",
		stoppedRefused: "Das Sicherungsziel hat ein Hochladen abgelehnt.",
		invalidTarget: "Das Sicherungsziel kann erst wieder verwendet werden, wenn du es änderst.",
		catchUpFailed: "Diese Sitzung konnte 7 Tage lang nicht gesichert werden. Öffne sie, um es erneut zu versuchen.",
		restoreCancelled: "Die Wiederherstellung wurde abgebrochen. Nichts hat sich geändert.",
		restoreFailed: "Die Wiederherstellung ist fehlgeschlagen. Nichts hat sich geändert. Versuche es erneut.",
		restoreStaged: "Die Wiederherstellung ist fertig. Pi wird neu gestartet…",
		restoreReloaded:
			"Die Wiederherstellung wurde beendet, weil das Sicherungs-Plugin neu geladen wurde. Nichts hat sich geändert. Versuche es erneut.",
		restoreStuck:
			"Die Wiederherstellung ist mittendrin fehlgeschlagen und ließ sich nicht rückgängig machen. Pi nimmt bis zum Neustart keine Änderungen an und startet danach möglicherweise als das wiederhergestellte Pi.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Dein Pi wird wiederhergestellt…"
				: `Dein Pi wird wiederhergestellt… ${formatNumber(done)} von ${formatNumber(total)} Sitzungen`,
		restoreElsewhere:
			"Änderungen, die während der Wiederherstellung anderswo gemacht werden, bleiben nicht erhalten.",
		restoreCancel: "Abbrechen",
		notSupervised:
			"Pi läuft im Vordergrund (pi-roam server), daher würde es nach der Wiederherstellung nichts neu starten. Starte es mit pi-roam start und starte dann die Wiederherstellung.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
