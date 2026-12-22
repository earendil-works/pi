// German catalog for pi.commands.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/commands";

const RESULT_FORMATS = {
	time: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
	date: { month: "short", day: "numeric" },
	year: { month: "short", day: "numeric", year: "numeric" },
} as const;

/** A list of commands, as this language joins it: one formatter, made once. */
const LIST = new Intl.ListFormat("de", { type: "conjunction" });

export const catalog = {
	namespace: "pi.commands",
	locale: "de",
	messages: {
		open: "Befehlsmenü",
		logKeys: "Tastendrücke protokollieren",
		search: "Befehle und Orte suchen",
		searchPi: "Pi durchsuchen",
		searchShort: "Pi durchsuchen…",
		searchRoot: "Befehle, Sitzungen und Dokumente suchen…",
		placeholder: "Suchen…",
		close: "Schließen",
		commands: "Befehle",
		resultTime: (at: number, format: keyof typeof RESULT_FORMATS) => formatTime(at, RESULT_FORMATS[format]),
		nothingFound: "Nichts gefunden",
		searching: "Wird gesucht…",
		more: (title: string) => `Mehr zu ${title}`,
		changeKeys: "Tastenkürzel ändern…",
		removeChip: (label: string) => `${label} verlassen`,
		failed: (title: string, why: string) => `${title} ist fehlgeschlagen: ${why}`,
		editorTitle: "Tastenkürzel",
		editorSummary: (count: number) =>
			count === 1 ? "1 Befehl von dir geändert" : `${formatNumber(count)} Befehle von dir geändert`,
		editorSkipped: (count: number) =>
			count === 1 ? "1 Änderung übersprungen" : `${formatNumber(count)} Änderungen übersprungen`,
		editorSearch: "Befehle suchen",
		editorByKeys: "Durch Tastendruck suchen",
		editorPressKeys: "Tasten drücken…",
		editorNoKey: "Kein Tastenkürzel",
		editorFromPi: "Von diesem Pi",
		editorFromPolicy: "Aus der Geräterichtlinie",
		editorYours: "Deine",
		editorRemoveKey: (key: string) => `${key} entfernen`,
		editorAlso: (titles: readonly string[]) => `Auch für: ${LIST.format(titles)}`,
		editorRemoved: (key: string) => `Entfernt: ${key}`,
		editorRestore: "Wiederherstellen",
		editorRestoreKey: (key: string) => `${key} wiederherstellen`,
		editorReset: "Zurücksetzen",
		editorResetCommand: (command: string) => `Tastenkürzel für ${command} zurücksetzen`,
		editorAdd: "Tastenkürzel hinzufügen",
		editorNewKey: "Neues Tastenkürzel",
		editorRecordHint:
			"Drücke die Tasten oder tippe ihre Namen ein (mod+k s, escape). Ein Druck auf Escape bricht ab.",
		editorNotAKey: (reason: string) => `Kein gültiges Tastenkürzel: ${reason}`,
		editorAddShort: "Hinzufügen",
		editorCancel: "Abbrechen",
		editorSave: "Speichern",
		editorPiProblem: (reason: string) => `Die keybindings.json dieses Pi wird übersprungen: ${reason}`,
		editorPolicyProblem: (reason: string) => `Die keybindings.json der Geräterichtlinie wird übersprungen: ${reason}`,
		editorYourProblem: (reason: string) => `Deine Änderung wird übersprungen: ${reason}`,
		editorFileHeld: (path: string, problems: string) =>
			`${path} kann nicht gelesen werden: ${problems}. Die zuletzt gültigen Tastenkürzel bleiben in Kraft.`,
		editorFileUnread: (path: string, problems: string) => `${path} kann nicht gelesen werden: ${problems}.`,
		editorFileKept: (path: string) =>
			`${path} hat eine Änderung, die nicht verwendet werden kann; die zuletzt gültigen Tastenkürzel bleiben in Kraft.`,
		editorPiSkipped: (path: string, command: string, reason: string) =>
			`Die Tastenkürzel für ${command} in ${path} werden übersprungen: ${reason}`,
		editorUnknown: "Kein Plugin stellt diesen Befehl bereit",
		editorUnknownGroup: "Von keinem Plugin bereitgestellt",
		editorOnly: (title: string) => `Angezeigt: ${title}`,
		editorShowAll: "Alle Befehle anzeigen",
		editorNoMatch: "Kein Befehl passt.",
		editorTools: "Importieren, exportieren, als JSON bearbeiten",
		editorEditJson: "Als JSON bearbeiten",
		editorExport: "Exportieren",
		editorImport: "Importieren",
		editorCopy: "Als JSON kopieren",
		editorUnreadable: (reason: string) => `Das ist keine Liste von Tastenkürzeln: ${reason}`,
		editorImportTitle: "Tastenkürzel importieren",
		editorImportNothing: "Dieser Import ändert nichts.",
		editorReplace: "Ersetzen",
		editorBackToDefaults: "zurück zu den Standardwerten",
		editorAdds: (keys: string) => `fügt ${keys} hinzu`,
		editorRemoves: (keys: string) => `entfernt ${keys}`,
		editorWithArgs: (value: string) => `→ ${value}`,
		editorArgs: "Wert",
		editorArgsNone: "Keiner (der Befehl fragt nach)",
		editorArgsJson: "Der JSON-Wert, den das Tastenkürzel an den Befehl übergibt.",
		editorArgsJsonOptional:
			"Der JSON-Wert, den das Tastenkürzel an den Befehl übergibt. Lass das Feld leer für keinen Wert.",
		editorArgsNeeded: "Dieser Befehl braucht einen Wert",
		editorArgsRefused: (reason: string) => `Der Befehl nimmt diesen Wert nicht an: ${reason}`,
		editorShowAllKeys: (count: number) => `Alle ${formatNumber(count)} Tastenkürzel anzeigen`,
		editorShowFewerKeys: "Weniger Tastenkürzel anzeigen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
