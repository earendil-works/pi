// German catalog for pi.control.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/control";

export const catalog = {
	namespace: "pi.control",
	locale: "de",
	messages: {
		noWork:
			"Zum Anwenden von Änderungen, Neustarten, Ein- und Ausschalten von Plugins und Ändern von Plugin-Quellen benötigen die Agenten dieser Sitzung das Recht, auf diesem Gerät zu arbeiten.",
		notStartable: (problems: string) =>
			`Nicht neu gestartet: Der Server würde mit dem Checkout in seinem jetzigen Zustand nicht starten, daher läuft er weiter.\n${problems}`,
		policyRefuses: (problems: string) =>
			`Nicht neu gestartet: Die Geräterichtlinie hat ein Problem, das der Start verweigern würde, daher läuft er weiter.\n${problems}`,
		cardApplying: "Plugin-Änderungen werden angewendet",
		cardApplied: "Plugin-Änderungen angewendet",
		cardApplyFailed: "Anwenden fehlgeschlagen",
		cardApplies: (count: number) =>
			count === 1 ? "Plugin-Änderungen angewendet" : `Plugin-Änderungen ${count}-mal angewendet`,
		cardRestarting: "Server wird neu gestartet",
		cardRestarted: "Server neu gestartet",
		cardRestartFailed: "Neustart fehlgeschlagen",
		cardRestarts: (count: number) => (count === 1 ? "Server neu gestartet" : `Server ${count}-mal neu gestartet`),
		cardConfigReading: "Konfiguration wird gelesen",
		cardConfigRead: "Konfiguration gelesen",
		cardConfigFailed: "Lesen der Konfiguration fehlgeschlagen",
		cardConfigReads: (count: number) =>
			count === 1 ? "Konfiguration gelesen" : `Konfiguration ${count}-mal gelesen`,
		cardListing: "Plugins werden aufgelistet",
		cardListed: "Plugins aufgelistet",
		cardListFailed: "Auflisten der Plugins fehlgeschlagen",
		cardLists: (count: number) => (count === 1 ? "Plugins aufgelistet" : `Plugins ${count}-mal aufgelistet`),
		cardTurningOn: (plugin: string, count: number) =>
			count === 1 ? `${plugin} wird eingeschaltet` : `${count} Plugins werden eingeschaltet`,
		cardTurningOff: (plugin: string, count: number) =>
			count === 1 ? `${plugin} wird ausgeschaltet` : `${count} Plugins werden ausgeschaltet`,
		cardTurnedOn: (plugin: string, count: number) =>
			count === 1 ? `${plugin} eingeschaltet` : `${count} Plugins eingeschaltet`,
		cardTurnedOff: (plugin: string, count: number) =>
			count === 1 ? `${plugin} ausgeschaltet` : `${count} Plugins ausgeschaltet`,
		cardSwitching: "Plugins werden geschaltet",
		cardSwitched: "Plugins geschaltet",
		cardSwitchFailed: "Schalten fehlgeschlagen",
		cardSwitches: (count: number) => (count === 1 ? "Plugins geschaltet" : `Plugins ${count}-mal geschaltet`),
		cardSourcesReading: "Plugin-Quellen werden gelesen",
		cardSourcesRead: "Plugin-Quellen gelesen",
		cardSourcesFailed: "Lesen der Plugin-Quellen fehlgeschlagen",
		cardSourcesReads: (count: number) =>
			count === 1 ? "Plugin-Quellen gelesen" : `Plugin-Quellen ${count}-mal gelesen`,
		cardChecking: "Plugin-Updates werden gesucht",
		cardChecked: "Nach Plugin-Updates gesucht",
		cardCheckFailed: "Suche nach Plugin-Updates fehlgeschlagen",
		cardChecks: (count: number) =>
			count === 1 ? "Nach Plugin-Updates gesucht" : `${count}-mal nach Plugin-Updates gesucht`,
		cardInstalling: "Plugin wird installiert",
		cardInstalled: "Plugin installiert",
		cardInstallFailed: "Installation fehlgeschlagen",
		cardInstalls: (count: number) => (count === 1 ? "Plugin installiert" : `${count}-mal Plugins installiert`),
		cardRemoving: "Plugin-Quelle wird entfernt",
		cardRemoved: "Plugin-Quelle entfernt",
		cardRemoveFailed: "Entfernen fehlgeschlagen",
		cardRemovals: (count: number) =>
			count === 1 ? "Plugin-Quelle entfernt" : `${count}-mal Plugin-Quellen entfernt`,
		cardUpdating: "Plugins werden aktualisiert",
		cardUpdated: "Plugins aktualisiert",
		cardUpdateFailed: "Aktualisierung fehlgeschlagen",
		cardUpdates: (count: number) => (count === 1 ? "Plugins aktualisiert" : `Plugins ${count}-mal aktualisiert`),
		cardRetrying: "Plugin-Quelle wird erneut versucht",
		cardRetried: "Plugin-Quelle erneut versucht",
		cardRetryFailed: "Erneuter Versuch fehlgeschlagen",
		cardRetries: (count: number) =>
			count === 1 ? "Plugin-Quelle erneut versucht" : `${count}-mal Plugin-Quellen erneut versucht`,
		cardInstallingSource: (source: string) => `${source} wird installiert`,
		cardInstalledSource: (source: string) => `${source} installiert`,
		cardRemovingSource: (source: string) => `${source} wird entfernt`,
		cardRemovedSource: (source: string) => `${source} entfernt`,
		cardUpdatingSource: (source: string) => `${source} wird aktualisiert`,
		cardUpdatedSource: (source: string) => `${source} aktualisiert`,
		cardRetryingSource: (source: string) => `${source} wird erneut versucht`,
		cardRetriedSource: (source: string) => `${source} erneut versucht`,
		cardMaking: "Neues Plugin wird angelegt",
		cardMade: "Neues Plugin angelegt",
		cardMakeFailed: "Anlegen des Plugins fehlgeschlagen",
		cardMakes: (count: number) => (count === 1 ? "Neues Plugin angelegt" : `${count} neue Plugins angelegt`),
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
		toolsTitle: "Plugin-Werkzeuge",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
