// German catalog for pi.backup.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/backup";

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
		serverStore: "Die Daten dieses Pi",
		notYet: "Noch nicht gesichert",
		sessions: "Sitzungen",
		synced: "Gesichert",
		retrying: "Erneuter Versuch",
		paused: "Pausiert",
		stopped: "Angehalten",
		uploading: "Wird hochgeladen",
		retryingWhy: (error: string) => `Erneuter Versuch: ${error}`,
		pausedOff: "Pausiert: Sicherung ist ausgeschaltet",
		pausedNoTarget: "Pausiert: Kein Speicherort gewählt",
		stoppedWhy: (error: string) => `Angehalten: ${error}`,
		since: (at: number) => `Seit ${formatTime(at, WHEN)}`,
		more: "Weitere Sitzungen",
		aSession: "Eine Sitzung",
		noSession: "Diese Sitzung existiert nicht mehr.",
		targetSuperseded: "Eine neuere Wahl, wohin Sicherungen gehen, wurde gespeichert.",
		policyWaitsForTarget: "Wartet auf ein gültiges Ziel.",
		policyNameOrganization: "Nenne die Organisation: Ein Radius-Ziel in einer Datei muss sagen, wessen Konto es ist.",
		policyMachineByKey: 'Nenne den Rechner des Ordners per Schlüssel: { "thing": "<Art>:<Schlüssel>" }.',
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
			"Nur dieser Rechner ist verbunden. Liegt die Sicherung auf einem anderen Computer, füge ihn zuerst mit „Rechner hinzufügen“ hinzu.",
		restoreMachineReady: "Bereit",
		restoreMachineUnavailable: "Nicht erreichbar",
		restoreAddMachine: "Rechner hinzufügen",
		restoreWhose: "Wessen Sicherung?",
		restoreNone: "Dort liegt keine Sicherung eines Pi.",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "Letzte Sicherung unbekannt"
					: days <= 0
						? `Zuletzt gesichert heute ${formatTime(at, CLOCK)}`
						: days === 1
							? `Zuletzt gesichert gestern ${formatTime(at, CLOCK)}`
							: `Zuletzt gesichert ${formatTime(at, WHEN)}`
			} · ${sessions === 1 ? "1 Sitzung" : `${sessions} Sitzungen`}`,
		restoreUnnamed: "Ein Pi",
		restoreKey: "Wiederherstellungsschlüssel",
		restoreKeyNote:
			"Optional: Mit dem Wiederherstellungsschlüssel des alten Pi bleiben seine Anmeldungen. Ohne ihn meldest du dich bei jeder erneut an.",
		restoreKeyShow: "Anzeigen",
		restoreKeyHide: "Ausblenden",
		restoreKeyWrong:
			"Dieser Schlüssel öffnet die Anmeldungen dieser Sicherung nicht. Nichts wurde geändert: Dieses Pi ist noch neu.",
		restoreBack: "Zurück",
		restoreDone: "Dein Pi wird wiederhergestellt… Diese Seite lädt neu, sobald es bereit ist.",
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
		notAbsolute: (path: string) => `${path} ist kein vollständiger Pfad: Beginne an der Wurzel des Dateisystems.`,
		insidePiData: "Eine Sicherung darf nicht in Pis eigenem Datenordner liegen.",
		noTarget: "Wähle zuerst einen Speicherort für Sicherungen.",
		notNewPi: "Dieses Pi ist nicht neu: Eine Wiederherstellung würde seine Daten ersetzen.",
		noBackupThere: (device: string) => `Hier liegt keine Sicherung von ${device}.`,
		restoring: "Eine Wiederherstellung läuft bereits.",
		uploadFailed: "Das Hochladen ist fehlgeschlagen.",
		stoppedDiverged:
			"Ein anderes Pi hat diese Sitzung zuerst fortgesetzt: Der Verlauf der Sicherung ist nicht der dieser Sitzung.",
		stoppedBehind: "Dieser Sitzung fehlen Änderungen, die ihre Sicherung schon enthält.",
		stoppedRefused: "Das Sicherungsziel hat ein Hochladen abgelehnt.",
		invalidTarget: "Das Sicherungsziel ist nicht nutzbar, bis du es änderst.",
		catchUpFailed:
			"Diese Sitzung konnte 7 Tage lang nicht gesichert werden. Wenn du sie öffnest, wird es erneut versucht.",
		restoreCancelled: "Die Wiederherstellung wurde abgebrochen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreFailed: "Die Wiederherstellung ist fehlgeschlagen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreStaged: "Die Wiederherstellung ist fertig: Pi startet damit neu.",
		restoreReloaded:
			"Die Wiederherstellung wurde beendet: Das Sicherungs-Plugin wurde neu geladen. Nichts hat sich geändert: Dieses Pi ist noch neu.",
		restoreStuck:
			"Die Wiederherstellung ist nach dem Markieren des wiederhergestellten Pi fehlgeschlagen, und die Markierung ließ sich nicht entfernen. Pi nimmt jetzt keine Änderungen an, und sein nächster Start kann das wiederhergestellte Pi werden.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Dein Pi wird wiederhergestellt…"
				: `Dein Pi wird wiederhergestellt… ${done} von ${total} Sitzungen`,
		restoreElsewhere:
			"Änderungen, die während der Wiederherstellung anderswo gemacht werden, bleiben nicht erhalten.",
		restoreCancel: "Abbrechen",
		notSupervised:
			"Nach der Wiederherstellung würde nichts dieses Pi neu starten: Es läuft im Vordergrund (pi-roam server). Starte es mit pi-roam start und stelle dann wieder her.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
