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
			"Ein anderer Ordner oder Rechner ist eine neue Sicherung: Jede Sitzung wird vollständig dorthin hochgeladen.",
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
		pausedNoTarget: "Pausiert: kein Speicherort ausgewählt",
		since: (at: number) => `Seit ${formatTime(at, WHEN)}`,
		more: "Weitere Sitzungen",
		aSession: "Eine Sitzung",
		noSession: "Diese Sitzung existiert nicht mehr.",
		targetSuperseded: "Inzwischen wurde ein neuer Speicherort für Sicherungen ausgewählt.",
		policyWaitsForTarget: "Wartet auf ein gültiges Ziel.",
		policyNameOrganization:
			"Nenne die Organisation: Ein Radius-Ziel in einer Datei muss angeben, wessen Konto es ist.",
		policyMachineByKey: 'Gib den Rechner des Ordners per Schlüssel an: { "thing": "<kind>:<key>" }.',
		policyTargetFailed: "Das Ziel ließ sich nicht öffnen.",
		folder: "Ein Ordner",
		radius: "Dein Radius-Konto",
		useRadius: "In deinem Radius-Konto sichern",
		radiusSetup: "Melde dich unter Global → Radius-Verbindung an, um hier zu sichern.",
		radiusOwner: "Ein Eigentümer muss sich unter Global → Radius-Verbindung anmelden, um hier zu sichern.",
		restoreWhy: "Ein Pi aus seiner Sicherung wiederherstellen",
		restoreFolder: "Ein Ordner",
		restoreOnMachine:
			"Ein Sicherungsordner liegt auf einem der Rechner dieses Pi. Liegt er auf einem Rechner, den du übersprungen hast, füge diesen zuerst hinzu.",
		restoreOnlyThisDevice:
			"Nur dieses Gerät ist verbunden. Liegt die Sicherung auf einem anderen Computer, füge ihn zuerst mit „Rechner hinzufügen“ hinzu.",
		restoreMachineReady: "Bereit",
		restoreMachineUnavailable: "Nicht verfügbar",
		restoreAddMachine: "Rechner hinzufügen",
		restoreWhose: "Wessen Sicherung?",
		restoreNone: "Dort liegt keine Sicherung eines Pi.",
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
			"Optional: Mit dem Wiederherstellungsschlüssel des alten Pi bleiben seine Anmeldungen erhalten. Ohne ihn meldest du dich überall erneut an.",
		restoreKeyShow: "Anzeigen",
		restoreKeyHide: "Ausblenden",
		restoreKeyWrong:
			"Dieser Schlüssel öffnet die Anmeldungen dieser Sicherung nicht. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreBack: "Zurück",
		restoreDone: "Dein Pi wird wiederhergestellt… Diese Seite wird neu geladen, sobald es bereit ist.",
		radiusSignedOut: "Dieses Pi ist derzeit nicht bei Radius angemeldet.",
		radiusOtherOrganization:
			"Dieses Pi ist bei einer anderen Radius-Organisation angemeldet als der, in der seine Sicherungen liegen.",
		noTargetType: (type: string) => `Hier gibt es kein Sicherungsziel vom Typ ${type}.`,
		badTargetSettings: (reason: string) => `Diese Einstellungen passen nicht zum Sicherungsziel: ${reason}`,
		machineUnavailable: "Der Rechner dieses Ordners ist momentan nicht erreichbar.",
		folderMissing: (path: string) =>
			`Der Ordner ${path} ist derzeit nicht vorhanden (Laufwerk oder Freigabe nicht verbunden?).`,
		notAFolder: (path: string) => `${path} ist kein Ordner.`,
		noAccess: (path: string) => `Pi darf nicht in ${path} schreiben.`,
		notAbsolute: (path: string) =>
			`${path} ist kein vollständiger Pfad: Er muss an der Wurzel des Dateisystems des Rechners beginnen.`,
		insidePiData: "Eine Sicherung darf nicht im eigenen Datenordner von Pi liegen.",
		noTarget: "Wähle zuerst einen Speicherort für Sicherungen.",
		notNewPi: "Dieses Pi ist nicht neu: Eine Wiederherstellung würde seine Daten ersetzen.",
		noBackupThere: (device: string) => `Hier liegt keine Sicherung von ${device}.`,
		restoring: "Eine Wiederherstellung läuft bereits.",
		uploadFailed: "Das Hochladen ist fehlgeschlagen.",
		stoppedDiverged:
			"Ein anderes Pi hat diese Sitzung zuerst fortgesetzt: Der Verlauf der Sicherung ist nicht der dieser Sitzung.",
		stoppedBehind: "Dieser Sitzung fehlen Änderungen, die ihre Sicherung schon enthält.",
		stoppedRefused: "Das Sicherungsziel hat ein Hochladen abgelehnt.",
		invalidTarget: "Das Sicherungsziel kann erst wieder verwendet werden, wenn du es änderst.",
		catchUpFailed:
			"Diese Sitzung konnte 7 Tage lang nicht gesichert werden. Wenn du sie öffnest, wird es erneut versucht.",
		restoreCancelled: "Die Wiederherstellung wurde abgebrochen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreFailed: "Die Wiederherstellung ist fehlgeschlagen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreStaged: "Die Wiederherstellung ist fertig: Pi startet damit neu.",
		restoreReloaded:
			"Die Wiederherstellung wurde beendet: Das Sicherungs-Plugin wurde neu geladen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreStuck:
			"Die Wiederherstellung ist nach dem Markieren des wiederhergestellten Pi fehlgeschlagen, und die Markierung ließ sich nicht entfernen. Pi nimmt jetzt keine Änderungen an, und beim nächsten Start kann es zum wiederhergestellten Pi werden.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Dein Pi wird wiederhergestellt…"
				: `Dein Pi wird wiederhergestellt… ${formatNumber(done)} von ${formatNumber(total)} Sitzungen`,
		restoreElsewhere:
			"Änderungen, die während der Wiederherstellung anderswo gemacht werden, bleiben nicht erhalten.",
		restoreCancel: "Abbrechen",
		notSupervised:
			"Nach der Wiederherstellung würde nichts dieses Pi neu starten: Es läuft im Vordergrund (pi-roam server). Starte es mit pi-roam start und starte dann die Wiederherstellung.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
