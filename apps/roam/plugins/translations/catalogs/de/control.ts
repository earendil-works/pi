// German catalog for pi.control.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/control";

export const catalog = {
	namespace: "pi.control",
	locale: "de",
	messages: {
		noWork:
			"Zum Anwenden von Änderungen, Neustarten, Ein- und Ausschalten von Plugins und Ändern von Plugin-Quellen benötigen die Agenten dieser Sitzung „Hier arbeiten“ auf „Dieses Gerät“.",
		notStartable: (problems: string) =>
			`Nicht neu gestartet: Der Server würde mit dem Checkout in seinem jetzigen Zustand nicht starten; er läuft weiter. ${problems}`,
		olderBase:
			"Nicht neu gestartet: Der Server läuft auf einer älteren Basis als sein Steuerungs-Plugin; er läuft weiter. " +
			"Starte ihn einmal in einem Terminal auf seinem Rechner mit pi-roam restart neu.",
		policyRefuses: (problems: string) =>
			`Nicht neu gestartet: Die Geräterichtlinie hat ein Problem, an dem der Start scheitern würde, daher läuft der Server weiter.\n${problems}`,
		cardApplying: "Plugin-Änderungen werden angewendet",
		cardApplied: "Plugin-Änderungen angewendet",
		cardApplyFailed: "Anwenden fehlgeschlagen",
		cardApplies: (count: number) =>
			count === 1 ? `Plugin-Änderungen angewendet` : `Plugin-Änderungen ${formatNumber(count)}-mal angewendet`,
		cardRestarting: "Server wird neu gestartet",
		cardRestarted: "Server neu gestartet",
		cardRestartFailed: "Neustart fehlgeschlagen",
		cardRestarts: (count: number) =>
			count === 1 ? `Server neu gestartet` : `Server ${formatNumber(count)}-mal neu gestartet`,
		cardConfigReading: "Konfiguration wird gelesen",
		cardConfigRead: "Konfiguration gelesen",
		cardConfigFailed: "Lesen der Konfiguration fehlgeschlagen",
		cardConfigReads: (count: number) =>
			count === 1 ? `Konfiguration gelesen` : `Konfiguration ${formatNumber(count)}-mal gelesen`,
		cardListing: "Plugins werden aufgelistet",
		cardListed: "Plugins aufgelistet",
		cardListFailed: "Auflisten der Plugins fehlgeschlagen",
		cardLists: (count: number) =>
			count === 1 ? `Plugins aufgelistet` : `Plugins ${formatNumber(count)}-mal aufgelistet`,
		cardErrorsReading: "Seitenfehler werden gelesen",
		cardErrorsRead: "Seitenfehler gelesen",
		cardErrorsFailed: "Lesen der Seitenfehler fehlgeschlagen",
		cardErrorsReads: (count: number) =>
			count === 1 ? `Seitenfehler gelesen` : `Seitenfehler ${formatNumber(count)}-mal gelesen`,
		cardTurningOn: (plugin: string) => `${plugin} wird eingeschaltet`,
		cardTurningOnMany: (count: number) => `${formatNumber(count)} Plugins werden eingeschaltet`,
		cardTurningOff: (plugin: string) => `${plugin} wird ausgeschaltet`,
		cardTurningOffMany: (count: number) => `${formatNumber(count)} Plugins werden ausgeschaltet`,
		cardTurnedOn: (plugin: string) => `${plugin} eingeschaltet`,
		cardTurnedOnMany: (count: number) => `${formatNumber(count)} Plugins eingeschaltet`,
		cardTurnedOff: (plugin: string) => `${plugin} ausgeschaltet`,
		cardTurnedOffMany: (count: number) => `${formatNumber(count)} Plugins ausgeschaltet`,
		cardSwitching: "Plugins werden umgeschaltet",
		cardSwitched: "Plugins umgeschaltet",
		cardSwitchFailed: "Umschalten fehlgeschlagen",
		cardSwitches: (count: number) =>
			count === 1 ? `Plugins umgeschaltet` : `Plugins ${formatNumber(count)}-mal umgeschaltet`,
		cardSourcesReading: "Plugin-Quellen werden gelesen",
		cardSourcesRead: "Plugin-Quellen gelesen",
		cardSourcesFailed: "Lesen der Plugin-Quellen fehlgeschlagen",
		cardSourcesReads: (count: number) =>
			count === 1 ? `Plugin-Quellen gelesen` : `Plugin-Quellen ${formatNumber(count)}-mal gelesen`,
		cardChecking: "Plugin-Updates werden geprüft",
		cardChecked: "Auf Plugin-Updates geprüft",
		cardCheckFailed: "Prüfung auf Plugin-Updates fehlgeschlagen",
		cardChecks: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Auf" : "auf"} Plugin-Updates geprüft`
				: `${formatNumber(count)}-mal auf Plugin-Updates geprüft`,
		cardInstalling: "Plugin wird installiert",
		cardInstalled: "Plugin installiert",
		cardInstallFailed: "Installation fehlgeschlagen",
		cardInstalls: (count: number) =>
			count === 1 ? `Plugin installiert` : `Plugins ${formatNumber(count)}-mal installiert`,
		cardRemoving: "Plugin-Quelle wird entfernt",
		cardRemoved: "Plugin-Quelle entfernt",
		cardRemoveFailed: "Entfernen fehlgeschlagen",
		cardRemovals: (count: number) =>
			count === 1 ? `Plugin-Quelle entfernt` : `Plugin-Quellen ${formatNumber(count)}-mal entfernt`,
		cardUpdating: "Plugins werden aktualisiert",
		cardUpdated: "Plugins aktualisiert",
		cardUpdateFailed: "Update fehlgeschlagen",
		cardUpdates: (count: number) =>
			count === 1 ? `Plugins aktualisiert` : `Plugins ${formatNumber(count)}-mal aktualisiert`,
		cardRetrying: "Erneuter Versuch mit einer Plugin-Quelle",
		cardRetried: "Plugin-Quelle erneut versucht",
		cardRetryFailed: "Erneuter Versuch fehlgeschlagen",
		cardRetries: (count: number) =>
			count === 1 ? `Plugin-Quelle erneut versucht` : `Plugin-Quellen ${formatNumber(count)}-mal erneut versucht`,
		cardInstallingSource: (source: string) => `${source} wird installiert`,
		cardInstalledSource: (source: string) => `${source} installiert`,
		cardRemovingSource: (source: string) => `${source} wird entfernt`,
		cardRemovedSource: (source: string) => `${source} entfernt`,
		cardUpdatingSource: (source: string) => `${source} wird aktualisiert`,
		cardUpdatedSource: (source: string) => `${source} aktualisiert`,
		cardRetryingSource: (source: string) => `Erneuter Versuch mit ${source}`,
		cardRetriedSource: (source: string) => `${source} erneut versucht`,
		cardMaking: "Neues Plugin wird erstellt",
		cardMade: "Neues Plugin erstellt",
		cardMakeFailed: "Erstellen des Plugins fehlgeschlagen",
		cardMakes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Neues" : "neues"} Plugin erstellt`
				: `${formatNumber(count)} neue Plugins erstellt`,
		itemPluginChanges: "Plugin-Änderungen",
		itemServer: "Server",
		itemApplied: "Angewendet",
		itemRestarted: "Neu gestartet",
		itemOn: "An",
		itemOff: "Aus",
		itemInstalled: "Installiert",
		itemRemoved: "Entfernt",
		itemUpdated: "Aktualisiert",
		itemRetried: "Erneut versucht",
		itemAllSources: "Alle Plugin-Quellen",
		itemSource: "Eine Plugin-Quelle",
		itemWorking: "In Arbeit",
		itemFailed: "Fehlgeschlagen",
		itemPlugins: "Plugins",
		itemOpenPlugins: "Plugins öffnen",
		toolsTitle: "Plugin-Werkzeuge",
		toolsNote:
			"Agenten können ändern, was auf diesem Pi läuft. Diese Werkzeuge erfordern „Hier arbeiten“ auf „Dieses Gerät“.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Plugin-Werkzeuge.",
		groupRuntime: "Server und Diagnose",
		groupPlugins: "Installierte Plugins",
		groupSources: "Quellen und Updates",
		toolApply: "Plugin-Änderungen anwenden",
		toolApplyLine: "Lädt geänderte Plugins auf dem Server und in jeder Sitzung.",
		toolRestart: "Server neu starten",
		toolRestartLine: "Unterbricht die Arbeit in allen Sitzungen kurz.",
		toolConfig: "Konfiguration lesen",
		toolErrors: "Seitenfehler lesen",
		toolErrorsLine: "Zeigt auch, wer den jeweiligen Fehler gemeldet hat.",
		toolList: "Plugins auflisten",
		toolSwitch: "Plugins ein- und ausschalten",
		toolSources: "Plugin-Quellen auflisten",
		toolCheckUpdates: "Auf Updates prüfen",
		toolInstall: "Plugins installieren",
		toolInstallLine: "Der Servercode der Plugins läuft mit Zugriff auf das gesamte Pi.",
		toolRemove: "Plugin-Quellen entfernen",
		toolRemoveLine: "Stoppt die Plugins, behält aber ihre Daten.",
		toolUpdate: "Plugins aktualisieren",
		toolRetry: "Fehlgeschlagene Installation wiederholen",
		toolNew: "Ein Plugin erstellen",
		toolNewLine: "In einem neuen Ordner auf dem Rechner des Servers.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
