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
		modelsUnlisted: "Die Modelle dieses Anbieters lassen sich gerade nicht auflisten.",
		modelsRefreshedLabel: "Modelle zuletzt aktualisiert",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Noch nicht",
		refreshModels: "Modelle aktualisieren",
		refreshFailed: "Die Modelle konnten nicht aktualisiert werden. Versuche es später erneut.",
		noCatalog: "Die Modellliste dieses Anbieters lässt sich nicht aktualisieren.",
		promptCache: "Prompt-Cache",
		cacheRetention: "Cache-Haltedauer",
		retentionShort: "Kurz",
		retentionLong: "Lang",
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Cache warm halten",
		keepWarmHint:
			"Frischt den Cache einer Unterhaltung auf, bevor er abläuft, wenn das weniger kostet, als ihn neu zu schreiben.",
		model: "Modell",
		modelSkeleton: "Modellname",
		chooseModel: "Modell auswählen",
		noModel: "Kein Modell ausgewählt",
		noModelRow: "Kein Modell",
		search: "Modelle suchen",
		noneFound: "Keine Modelle gefunden.",
		notAvailable: "Hier nicht verfügbar",
		noProviders: "Keine Modelle verfügbar. Sie kommen von einem Modellanbieter an diesem Ort oder einem darüber",
		noModelsHere: "Keine Modelle verfügbar. Sie kommen von einem Modellanbieter an diesem Ort oder einem darüber.",
		addProvider: "Modellanbieter hinzufügen",
		noModelsNotice: (noProviders: string) =>
			`${noProviders}. Bis einer hinzugefügt ist, erhalten Nachrichten keine Antwort.`,
		modelGone: (model: string) =>
			`${model} ist nicht mehr verfügbar. Nachrichten erhalten keine Antwort, bis du ein anderes Modell auswählst.`,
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
		modelsUnavailable: "Du hast keinen Zugriff auf diese Modelle.",
		notPresent: "Du bist nicht in diesem Arbeitsbereich.",
		notOffered: "Dieses Modell wird hier nicht angeboten.",
		signInFirst: "Melde dich erneut bei diesem Anbieter an.",
		checkName: "Verwende einen Anbieternamen mit 1 bis 200 Zeichen, ohne Steuerzeichen.",
		checkSchema: (problem: string) => `Diese Anbieterkonfiguration ist ungültig: ${problem}`,
		checkOauthIgnored: '"oauth" wird ignoriert. Melde dich stattdessen in der App mit OAuth an.',
		checkAppKeys: "Setze den Schlüssel über „Anmelden“ und die Header unter „Header“, nicht in der Konfiguration.",
		checkAdminLiteral:
			'Jeder auf diesem Rechner kann diese Datei lesen. Verwende für den Schlüssel stattdessen "$NAME" oder "!command".',
		checkModelTwice: (at: number) => `Modell ${at} ist doppelt aufgeführt.`,
		checkModelKey: "Setze den Schlüssel beim Anbieter, nicht bei einem Modell oder einer Überschreibung.",
		checkModelHeaders:
			"Die Header eines Modells haben nur feste Werte. Setze eine Variable oder einen Befehl stattdessen beim Anbieter.",
		checkRadiusRoute: "Adresse und API von Radius ergeben sich aus seiner Anmeldung und lassen sich nicht ändern.",
		checkEmpty: 'Gib "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" oder "authHeader" an.',
		checkModelApi: (at: number) => `Modell ${at} verwendet eine API, die dieser Anbieter nicht unterstützt.`,
		checkNoModels: 'Gib unter "models" mindestens ein Modell an.',
		checkCompatibleApi:
			'Setze "api" beim Anbieter oder bei jedem Modell auf eine dieser APIs: openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.',
		checkNoAddress: 'Setze "baseUrl" beim Anbieter oder bei jedem Modell.',
		checkAddress: "Gib eine Adresse ein, die mit http:// oder https:// beginnt.",
		compatibleName: "Kompatibler Endpunkt",
		compatibleKey: "API-Schlüssel",
		noModelsRefresh:
			"Dieser Endpunkt hat keine Modellliste zum Aktualisieren. Füge seine Modelle in seinen Einstellungen hinzu.",
		composeNoApi: (model: string) => `Modell ${model} hat keine "api". Setze sie beim Modell oder beim Anbieter.`,
		composeNoAddress: (model: string) =>
			`Modell ${model} hat keine "baseUrl". Setze sie beim Modell oder beim Anbieter.`,
		keyMissing: (...names: string[]) =>
			`Der Schlüssel verwendet ${LIST.format(names)}. ${names.length === 1 ? "Diese Variable ist" : "Diese Variablen sind"} in der Login-Shell nicht gesetzt.`,
		keyFailed: "Der Befehl des Schlüssels ist fehlgeschlagen.",
		keyStopped: "Die Variablen der Login-Shell können gerade nicht gelesen werden.",
		headerMissing: (header: string, ...names: string[]) =>
			`Header ${header} verwendet ${LIST.format(names)}. ${names.length === 1 ? "Diese Variable ist" : "Diese Variablen sind"} in der Login-Shell nicht gesetzt.`,
		headerFailed: (header: string) => `Der Befehl von Header ${header} ist fehlgeschlagen.`,
		keySlow: "Den Schlüssel abzurufen hat zu lange gedauert. Versuche es erneut.",
		configStale: "Die Konfiguration dieses Modells hat sich inzwischen geändert. Versuche es erneut.",
		keySwitched: "Der Schlüssel hat sich während der Anfrage geändert. Versuche es erneut.",
		addressChanged: "Die Adresse des Anbieters hat sich geändert. Melde dich erneut an.",
		keyNotEnough: "Dieser Anbieter braucht mehr als einen Schlüssel. Melde dich in der App an.",
		authHeaderNoKey: "Der Bearer-Header braucht einen Schlüssel.",
		ownersOnly:
			"Nur ein Eigentümer kann diesen Anbieter ändern, weil sein Schlüssel oder ein Header eine Variable oder einen Befehl verwendet.",
		headerReference: "Nur ein Eigentümer kann unter „Schlüssel“ eine Variable oder einen Befehl verwenden.",
		keyValueLiteral: 'Gib hier "$NAME" oder "!command" ein. Den Schlüssel selbst gibst du über „Anmelden“ ein.',
		changedMeanwhile: "Dieser Anbieter wurde inzwischen geändert. Lade neu und versuche es erneut.",
		signInAtAddress: "Dieser Anbieter hat eine eigene Adresse. Melde dich in seinen Einstellungen erneut an.",
		checkModelId: (model: string) => `Die ID des Modells muss ${model} sein.`,
		keptField: (file: string) => `In ${file} dieses Pi festgelegt. Bearbeite die Datei, um es zu ändern.`,
		keyInFile: (file: string) =>
			`Der Schlüssel dieses Anbieters ist in ${file} festgelegt, daher kannst du dich hier nicht anmelden. Bearbeite die Datei, um ihn zu ändern.`,
		keeperWaiting: "Dieser Anbieter lässt sich gerade nicht laden, daher wurde er nicht geändert.",
		keptPending:
			"Der Eintrag dieses Anbieters in models.json gilt nicht. Führe `pi-roam config check` aus, um den Grund zu sehen.",
		configNoLongerFits:
			"Die Konfiguration dieses Anbieters ist nach einem Update nicht mehr gültig. Korrigiere sie über „Als JSON bearbeiten“.",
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
		addressHint:
			"Anfragen gehen an diese Adresse statt an die des Anbieters. Lass das Feld leer, um die des Anbieters zu verwenden.",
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
		editAsJsonHint: "Konfiguration als JSON, ohne Schlüssel und Header",
		notJson: (problem: string) => `Kein JSON: ${problem}`,
		jsonNotObject: "Gib ein JSON-Objekt mit den Feldern des Anbieters ein.",
		save: "Speichern",
		key: "Schlüssel",
		keyStored: "Angemeldet",
		keyNone: "Nicht festgelegt. Melde dich an, um einen hinzuzufügen.",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Schlüsselwert",
		keyValueHint:
			'Gib "$NAME" ein, um eine Variable der Login-Shell zu verwenden, oder "!command", um einen Befehl auf dem Server auszuführen. Beides wird bei jeder Anfrage gelesen. Den Schlüssel selbst gibst du über „Anmelden“ ein.',
		headerValues: "Header-Werte",
		resetReasoning: "Reasoning zurücksetzen",
		apiInherited: "Wie beim Endpunkt",
		fieldImages: "Akzeptiert Bilder",
		pricesHint: "Preise pro Million Token. Lass ein Feld leer, wenn es keinen Preis gibt.",
		priceInput: "Eingabe",
		priceOutput: "Ausgabe",
		priceCacheRead: "Cache-Lesezugriffe",
		priceCacheWrite: "Cache-Schreibzugriffe",
		checkNumbers: "Gib für Kontextfenster und max. Ausgabe ganze Zahlen über 0 ein und für Preise Zahlen ab 0.",
		anyKeyHint: "Ein lokaler Server akzeptiert jeden Schlüssel.",
		addModel: "Modell hinzufügen",
		addedHere: "Von Hand hinzugefügt, nicht aus dem Katalog des Anbieters.",
		removeModel: "Modell entfernen",
		reset: "Zurücksetzen",
		defaultValue: (value: string) => `Standard: ${value}`,
		fieldId: "ID",
		fieldName: "Name",
		fieldContextWindow: "Kontextfenster",
		fieldMaxTokens: "Max. Ausgabe",
		fieldReasoning: "Reasoning",
		fieldInput: "Eingabe",
		needsModel: "Die Konfiguration dieses Anbieters hat sich geändert. Versuche es erneut.",
		notConfigurable: "Dieser Modellanbieter hat hier keine Konfiguration.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
