// German catalog for pi.providers.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/providers";

/** How `refreshedAt` shows the time. */
const REFRESHED: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How a lifetime shows each unit (see the providers plugin's `lifetime`). */
const HOURS: Intl.NumberFormatOptions = { style: "unit", unit: "hour", unitDisplay: "long" };
const MINUTES: Intl.NumberFormatOptions = { style: "unit", unit: "minute", unitDisplay: "long" };
const SECONDS: Intl.NumberFormatOptions = { style: "unit", unit: "second", unitDisplay: "long" };

/** `seconds` in the largest unit that divides it: "1 Stunde", "5 Minuten", "90 Sekunden". */
function lifetime(seconds: number): string {
	if (seconds % 3600 === 0) return formatNumber(seconds / 3600, HOURS);
	if (seconds % 60 === 0) return formatNumber(seconds / 60, MINUTES);
	return formatNumber(seconds, SECONDS);
}

/** A list of variables, as this language joins it: one formatter, made once. */
const LIST = new Intl.ListFormat("de", { type: "conjunction" });

export const catalog = {
	namespace: "pi.providers",
	locale: "de",
	messages: {
		modelProvider: "Modellanbieter",
		tickRead: "Ansehen",
		tickUse: "Verwenden",
		tickManage: "Verwalten",
		tickConfigure: "Konfigurieren",
		tickSignIn: "Anmelden",
		providerText: (value: string) => value,
		provider: "Anbieter",
		status: "Status",
		signedIn: "Angemeldet",
		signedInHow: (how: string) => `Angemeldet · ${how}`,
		methodSubscription: "Abonnement",
		methodApiKey: "API-Schlüssel",
		signInAgain: "Erneut anmelden",
		finishSignIn: "Schließe zuerst die Anmeldung ab.",
		models: "Modelle",
		hideModels: "Modelle ausblenden",
		noModels: "Keine Modelle für dieses Konto.",
		modelsUnlisted: "Die Modelle lassen sich gerade nicht auflisten.",
		modelsRefreshedLabel: "Modelle zuletzt aktualisiert",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Noch nicht",
		refreshModels: "Modelle aktualisieren",
		refreshFailed: "Die Modelle konnten nicht aktualisiert werden. Versuche es später erneut.",
		noCatalog: "Die Modelle dieses Anbieters werden hier nicht aktualisiert.",
		promptCache: "Prompt-Cache",
		cacheRetention: "Cache-Haltedauer",
		retentionShort: "Kurz",
		retentionLong: "Lang",
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Cache warm halten",
		keepWarmHint:
			"Frischt den Cache einer Unterhaltung auf, bevor er abläuft, solange das weniger kostet, als ihn neu zu schreiben.",
		model: "Modell",
		modelSkeleton: "Modellname",
		chooseModel: "Modell auswählen",
		noModel: "Kein Modell ausgewählt",
		noModelRow: "Kein Modell",
		search: "Modelle suchen",
		noneFound: "Keine Modelle gefunden.",
		notAvailable: "Hier nicht verfügbar",
		noProviders:
			"Hier gibt es keine Modelle: Ein Modellanbieter in diesem Arbeitsbereich oder darüber stellt sie bereit",
		noModelsHere: "Hier gibt es keine Modelle: Ein Modellanbieter an diesem Ort oder darüber stellt sie bereit.",
		addProvider: "Modellanbieter hinzufügen",
		noModelsNotice: (noProviders: string) =>
			`${noProviders}. Nachrichten erhalten keine Antwort, bis ein Anbieter Modelle bereitstellt.`,
		modelGone: (model: string) =>
			`${model} wird hier nicht mehr angeboten: Nachrichten erhalten keine Antwort, bis ein anderes Modell ausgewählt ist.`,
		thinkingLevel: "Denkstufe",
		changeModel: "Modell wechseln…",
		thinkingLevelCommand: "Denkstufe…",
		modelThinkingLevel: "Denkstufe des Modells ändern",
		noModelChosen: "Noch kein Modell ausgewählt.",
		noThinkingLevels: "Dieses Modell hat keine Denkstufen.",
		thinking: "Denken",
		pickedModel: (name: string, provider: string) => `Modell: ${name} (${provider})`,
		pickedLevel: (level: string) => `Denkstufe: ${level}`,
		modelsTitle: "Modelle",
		modelMention: "Modell",
		thinkingTitle: "Denkstufen",
		thinkingMention: "Denkstufe",
		noAttempt:
			"Dieser Anmeldeversuch gehört nicht dir, wurde schon verwendet oder ist abgelaufen. Melde dich erneut an.",
		notInSession: "Du hast keinen Zugriff auf diese Sitzung.",
		modelsUnavailable: "Du hast keinen Zugriff auf die Modelle hier.",
		notPresent: "Du bist nicht in diesem Arbeitsbereich.",
		notOffered: "Dieses Modell wird hier nicht angeboten.",
		signInFirst: "Melde dich erneut bei diesem Anbieter an.",
		checkName: "Kein Anbietername: 1 bis 200 Zeichen, keine Steuerzeichen.",
		checkSchema: (problem: string) => `Kein Anbietereintrag im Format von pi: ${problem}`,
		checkOauthIgnored: "OAuth-Anmeldungen erfolgen in der App: oauth wird nicht angewendet.",
		checkAppKeys: "Setze den Schlüssel über „Anmelden“ und Header in ihren Zeilen: nicht in der Konfiguration.",
		checkAdminLiteral:
			'Ein Schlüssel in einer Datei, die jeder auf diesem Rechner lesen kann: Verwende stattdessen "$NAME" oder "!command".',
		checkModelTwice: (at: number) => `Modell ${at} ist doppelt aufgeführt.`,
		checkModelKey: "Ein Modell oder eine Überschreibung hat keinen eigenen Schlüssel: Setze ihn beim Anbieter.",
		checkModelHeaders:
			"Die Header eines Modells haben nur feste Werte: Eine Variable oder ein Befehl gehört zum Anbieter.",
		checkRadiusRoute:
			"Die Adresse von Radius ergibt sich aus seiner Anmeldung: baseUrl und api lassen sich nicht festlegen.",
		checkEmpty: 'Gib "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" oder "authHeader" an.',
		checkModelApi: (at: number) => `Modell ${at}: an diese API kann pi hier nicht senden.`,
		checkNoModels: "Enthält keine Modelle.",
		checkCompatibleApi:
			"Spricht eine dieser APIs: openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.",
		checkNoAddress: "Braucht eine Adresse (baseUrl), beim Anbieter oder bei jedem Modell.",
		checkAddress: "Eine Adresse beginnt mit http:// oder https://.",
		compatibleName: "Kompatibler Endpunkt",
		compatibleKey: "API-Schlüssel",
		noModelsRefresh:
			"Die Modelle dieses Endpunkts stammen aus seiner Konfiguration: Füge sie in seinen Einstellungen hinzu.",
		composeNoApi: (model: string) => `Modell ${model}: keine "api", weder beim Anbieter noch beim Modell.`,
		composeNoAddress: (model: string) => `Modell ${model}: keine "baseUrl", weder beim Anbieter noch beim Modell.`,
		keyMissing: (...names: string[]) =>
			`Sein Schlüssel liest ${LIST.format(names)}: in der Login-Shell nicht gesetzt.`,
		keyFailed: "Sein Schlüsselbefehl ist fehlgeschlagen.",
		keyStopped: "Die Variablen der Login-Shell können gerade nicht gelesen werden.",
		headerMissing: (header: string, ...names: string[]) =>
			`Header ${header} liest ${LIST.format(names)}: in der Login-Shell nicht gesetzt.`,
		headerFailed: (header: string) => `Der Befehl von Header ${header} ist fehlgeschlagen.`,
		keySlow: "Sein Schlüssel hat zu lange gebraucht.",
		configStale: "Die Konfiguration dieses Modells hat sich inzwischen geändert. Versuche es erneut.",
		keySwitched: "Sein Schlüssel hat sich während der Anfrage geändert. Versuche es erneut.",
		addressChanged: "Melde dich erneut an: Seine Adresse hat sich geändert.",
		keyNotEnough: "Dieser Anbieter braucht mehr als einen Schlüssel: Melde dich in der App an.",
		authHeaderNoKey: "Der Bearer-Header braucht einen Schlüssel.",
		ownersOnly:
			"Nur ein Eigentümer kann diesen Anbieter ändern: Sein Schlüssel oder ein Header liest eine Variable oder führt einen Befehl aus.",
		headerReference: "Nur ein Eigentümer kann unter „Schlüssel“ eine Variable oder einen Befehl festlegen.",
		keyValueLiteral:
			"Ein Schlüsselwert liest eine Variable oder führt einen Befehl aus: Gib einen Schlüssel über „Anmelden“ ein.",
		changedMeanwhile: "Inzwischen geändert: Neu laden.",
		signInAtAddress: "Melde dich in seinen Einstellungen für seine Adresse an.",
		checkModelId: (model: string) => `Die ID des Modells muss ${model} sein.`,
		keptField: (file: string) => `In ${file} dieses Pi festgelegt: Bearbeite die Datei, um es zu ändern.`,
		keyInFile: (file: string) => `Sein Schlüssel ist in ${file} festgelegt: keine Anmeldung hier.`,
		keeperWaiting: "Sein Anbieter lässt sich gerade nicht laden: so belassen, wie er war.",
		keptPending: "Sein Eintrag in models.json gilt gerade nicht: siehe `pi-roam config check`.",
		configNoLongerFits: "Seine Konfiguration passt nicht mehr: Bearbeite sie als JSON.",
		connection: "Verbindung",
		advanced: "Erweitert",
		retryRead: "Werte neu laden",
		savedReadFailed: "Gespeichert, aber die aktualisierten Werte konnten nicht geladen werden.",
		details: "Details",
		copied: "Kopiert",
		signInNeeded: "Anmeldung erforderlich",
		loading: "Wird geladen…",
		positiveInteger: "Gib eine ganze Zahl größer als 0 ein.",
		requiredName: "Gib einen Namen ein.",
		removeModelHint: (name: string) => `${name} für alle entfernen, die diesen Anbieter verwenden?`,
		removeHeaderHint: (name: string) =>
			`Anfragen an diesen Anbieter enthalten den konfigurierten Header ${name} nicht mehr.`,
		address: "Adresse",
		providerDefault: "Standard des Anbieters",
		addressHint: "Anfragen gehen hierhin statt an die Adresse des Anbieters. Leer: die des Anbieters.",
		addressHintCompatible: "Die Adresse des Servers und die API, die er spricht.",
		api: "API",
		headers: "Header",
		noHeaders: "Keine Header.",
		headerName: "Name",
		headerValue: "Wert",
		removeHeader: "Entfernen",
		headerSet: "Gesetzt",
		fromCommand: "Aus einem Befehl",
		fromVariables: (names: readonly string[]) => `Aus ${LIST.format(names)}`,
		bearerHeader: "Bearer-Header",
		bearerHeaderHint: "Sendet den Schlüssel als Authorization: Bearer.",
		editAsJson: "Als JSON bearbeiten",
		editAsJsonHint: "Der Anbietereintrag von pi, ohne Schlüssel und ohne die Header des Anbieters",
		notJson: (problem: string) => `Kein JSON: ${problem}`,
		jsonNotObject: "Kein Anbietereintrag: Erwartet wird ein Objekt mit seinen Feldern.",
		save: "Speichern",
		key: "Schlüssel",
		keyStored: "Angemeldet",
		keyNone: "Keiner: anmelden",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Schlüsselwert",
		keyValueHint:
			'"$NAME" liest eine Variable der Login-Shell, "!command" führt einen Befehl auf dem Server aus, je Anfrage. Einen Schlüssel im Klartext gibst du über „Anmelden“ ein.',
		headerValues: "Header-Werte",
		resetReasoning: "Reasoning zurücksetzen",
		apiInherited: "Die des Endpunkts",
		fieldImages: "Akzeptiert Bilder",
		pricesHint: "Preise pro Million Token; leer: keine.",
		priceInput: "Eingabe",
		priceOutput: "Ausgabe",
		priceCacheRead: "Cache-Lesezugriffe",
		priceCacheWrite: "Cache-Schreibzugriffe",
		checkNumbers: "Kontextfenster und max. Ausgabe sind ganze Zahlen über 0, ein Preis eine Zahl ab 0.",
		anyKeyHint: "Ein lokaler Server akzeptiert jeden Schlüssel.",
		addModel: "Modell hinzufügen",
		addedHere: "Hier hinzugefügt: nicht im Katalog des Anbieters.",
		removeModel: "Modell entfernen",
		reset: "Zurücksetzen",
		defaultValue: (value: string) => `Standard: ${value}`,
		fieldId: "ID",
		fieldName: "Name",
		fieldContextWindow: "Kontextfenster",
		fieldMaxTokens: "Max. Ausgabe",
		fieldReasoning: "Reasoning",
		fieldInput: "Eingabe",
		needsModel: "Die Anmeldung dieses Anbieters gilt pro Modell: Ein Update ist nötig.",
		notConfigurable: "Dieser Modellanbieter hat hier keine Konfiguration.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
