// German catalog for pi.providers.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/providers";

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

export const catalog = {
	namespace: "pi.providers",
	locale: "de",
	messages: {
		modelProviders: "Modellanbieter",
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
		noModels: "Keine Modelle für dieses Konto.",
		modelsUnlisted: "Die Modelle lassen sich gerade nicht auflisten.",
		modelsRefreshedLabel: "Modelle zuletzt aktualisiert",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Noch nicht",
		refreshModels: "Aktualisieren",
		refreshFailed: "Die Modelle konnten nicht aktualisiert werden. Versuche es später noch einmal.",
		noCatalog: "Die Modelle dieses Anbieters werden hier nicht aktualisiert.",
		promptCache: "Prompt-Cache",
		cacheRetention: "Cache-Dauer",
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
		thinking: "Denken",
		pickedModel: (name: string, provider: string) => `Modell: ${name} (${provider})`,
		pickedLevel: (level: string) => `Denkstufe: ${level}`,
		modelsTitle: "Modelle",
		modelMention: "Modell",
		thinkingTitle: "Denkstufen",
		thinkingMention: "Denkstufe",
		noAttempt:
			"Dieser Versuch, dich anzumelden, gehört dir nicht, wurde bereits verwendet oder ist abgelaufen. Melde dich erneut an.",
		notInSession: "Du hast keinen Zugriff auf diese Sitzung.",
		modelsUnavailable: "Die Modelle hier sind dir nicht freigegeben.",
		notPresent: "Du bist nicht in diesem Arbeitsbereich.",
		notOffered: "Dieses Modell wird hier nicht angeboten.",
		signInFirst: "Melde dich erneut bei diesem Anbieter an.",
		providersLine: "Die Modellanbieter, bei denen sich die Sitzungen hier für Modelle anmelden.",
		checkName: "Kein Anbietername: 1 bis 200 Zeichen, keine Steuerzeichen.",
		checkSchema: (problem: string) => `Kein Anbietereintrag in pis Format: ${problem}`,
		checkOauthIgnored: "OAuth-Anmeldungen geschehen in der App: oauth wird nicht übernommen.",
		checkAppKeys: "Den Schlüssel setzt Anmelden, Header ihre eigenen Zeilen: nicht die Konfiguration.",
		checkAdminLiteral:
			'Ein Schlüssel in einer Datei, die jeder Benutzer dieses Rechners lesen kann: nimm stattdessen "$NAME" oder "!befehl".',
		checkModelTwice: (at: number) => `Das Modell ${at} steht zweimal da.`,
		checkModelKey: "Ein Modell oder eine Überschreibung nimmt keinen Schlüssel: setze ihn beim Anbieter.",
		checkModelHeaders:
			"Die Header eines Modells nehmen nur feste Werte: eine Variable oder ein Befehl gehört zum Anbieter.",
		checkRadiusRoute: "Radius' Adresse kommt mit seiner Anmeldung: baseUrl und api lassen sich nicht setzen.",
		checkEmpty: 'Gib "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" oder "authHeader" an.',
		checkModelApi: (at: number) => `Modell ${at}: an diese API kann pi hier nicht senden.`,
		checkNoModels: "Nennt keine Modelle.",
		checkCompatibleApi:
			"Spricht eine von openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.",
		checkNoAddress: "Braucht eine Adresse (baseUrl), beim Anbieter oder bei jedem Modell.",
		checkAddress: "Eine Adresse beginnt mit http:// oder https://.",
		compatibleName: "Kompatibler Endpunkt",
		compatibleKey: "API-Schlüssel",
		noModelsRefresh:
			"Die Modelle dieses Endpunkts sind die seiner Konfiguration: füge sie in seinen Einstellungen hinzu.",
		composeNoApi: (model: string) => `Modell ${model}: keine "api", weder beim Anbieter noch beim Modell.`,
		composeNoAddress: (model: string) => `Modell ${model}: keine "baseUrl", weder beim Anbieter noch beim Modell.`,
		keyMissing: (names: string) => `Sein Schlüssel liest ${names}, das in der Login-Shell nicht gesetzt ist.`,
		keyFailed: "Sein Schlüsselbefehl ist fehlgeschlagen.",
		keyStopped: "Die Variablen der Login-Shell können gerade nicht gelesen werden.",
		headerMissing: (header: string, names: string) =>
			`Header ${header} liest ${names}, das in der Login-Shell nicht gesetzt ist.`,
		headerFailed: (header: string) => `Der Befehl von Header ${header} ist fehlgeschlagen.`,
		keySlow: "Sein Schlüssel hat zu lange gebraucht.",
		configStale: "Die Konfiguration dieses Modells hat sich inzwischen geändert. Versuch es noch einmal.",
		keySwitched: "Sein Schlüssel hat sich während der Anfrage geändert. Versuch es noch einmal.",
		addressChanged: "Melde dich erneut an: seine Adresse hat sich geändert.",
		keyNotEnough: "Dieser Anbieter braucht mehr als einen Schlüssel: melde dich in der App an.",
		authHeaderNoKey: "Der Bearer-Header braucht einen Schlüssel.",
		ownersOnly:
			"Nur ein Besitzer ändert diesen Anbieter: sein Schlüssel oder ein Header liest eine Variable oder führt einen Befehl aus.",
		headerReference: "Nur ein Besitzer setzt eine Variable oder einen Befehl, unter Schlüssel.",
		keyValueLiteral:
			"Ein Schlüsselwert liest eine Variable oder führt einen Befehl aus: gib einen Schlüssel über Anmelden ein.",
		changedMeanwhile: "Inzwischen geändert: neu laden.",
		signInAtAddress: "Melde dich in seinen Einstellungen für seine Adresse an.",
		checkModelId: (model: string) => `Die ID des Modells muss ${model} sein.`,
		keptField: (file: string) => `In der ${file} dieses Pi festgelegt: ändere die Datei, um es zu ändern.`,
		keyInFile: (file: string) => `Sein Schlüssel steht in ${file}: hier keine Anmeldung.`,
		keptPending: "Sein Eintrag in models.json gilt gerade nicht: siehe `p4 config check`.",
		configNoLongerFits: "Seine Konfiguration passt nicht mehr: bearbeite sie als JSON.",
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
		fromVariables: (names: string) => `Aus ${names}`,
		bearerHeader: "Bearer-Header",
		bearerHeaderHint: "Sendet den Schlüssel als Authorization: Bearer.",
		editAsJson: "Als JSON bearbeiten",
		editAsJsonHint: "Der Anbietereintrag von pi, ohne Schlüssel und ohne die Header des Anbieters",
		notJson: (problem: string) => `Kein JSON: ${problem}`,
		jsonNotObject: "Kein Anbietereintrag: ein Objekt seiner Felder.",
		save: "Speichern",
		key: "Schlüssel",
		keyStored: "Angemeldet",
		keyNone: "Keiner: anmelden",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Schlüsselwert",
		keyValueHint:
			'"$NAME" liest eine Variable der Login-Shell, "!command" führt einen Befehl auf dem Server aus, je Anfrage. Ein Schlüssel, wie er ist, geht über Anmelden.',
		headerValues: "Header-Werte",
		anyKeyHint: "Ein lokaler Server nimmt jeden Schlüssel.",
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
		needsModel: "Die Anmeldung dieses Anbieters gilt pro Modell: aktualisiere.",
		notConfigurable: "Dieser Modellanbieter hat hier keine Konfiguration.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
