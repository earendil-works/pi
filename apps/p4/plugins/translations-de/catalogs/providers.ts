// German catalog for pi.providers.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/providers";

export const catalog = {
	namespace: "pi.providers",
	locale: "de",
	messages: {
		plugin: "Modellanbieter",
		modelProviders: "Modellanbieter",
		modelProvider: "Modellanbieter",
		tickRead: "Ansehen",
		tickUse: "Verwenden",
		tickManage: "Verwalten",
		providerText: (value: string) => value,
		provider: "Anbieter",
		status: "Status",
		signedIn: "Angemeldet",
		signedInHow: (how: string) => `Angemeldet · ${how}`,
		linkedRadiusStatus: "Mit Global → Radius verknüpft",
		linkedRadiusNeedsSignIn: "Mit Global → Radius verknüpft · Anmeldung erforderlich",
		openRadius: "Global → Radius öffnen",
		methodSubscription: "Abonnement",
		methodApiKey: "API-Schlüssel",
		fromVariable: (variable: string) => `Aus Umgebungsvariable ${variable}`,
		fromVariableNotFollowed: (variable: string) =>
			`Aus Umgebungsvariable ${variable} · Änderungen werden erst nach einem Neustart von Pi übernommen`,
		signInAgain: "Erneut anmelden",
		finishSignIn: "Schließe zuerst die Anmeldung ab.",
		models: "Modelle",
		noModels: "Keine Modelle für dieses Konto.",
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
		thinking: "Denken",
		pickedModel: (name: string, provider: string) => `Modell: ${name} (${provider})`,
		pickedLevel: (level: string) => `Denkstufe: ${level}`,
		modelsTitle: "Modelle",
		modelMention: "Modell",
		thinkingTitle: "Denkstufen",
		thinkingMention: "Denkstufe",
		linkedRadius: "Verwalte diesen Anbieter unter Global → Radius.",
		linkedRadiusSignIn: "Melde dieses Pi unter Global → Radius an, um diesen Anbieter zu nutzen.",
		noAttempt:
			"Dieser Versuch, dich anzumelden, gehört dir nicht, wurde bereits verwendet oder ist abgelaufen. Melde dich erneut an.",
		notInSession: "Du hast keinen Zugriff auf diese Sitzung.",
		notPresent: "Du bist nicht in diesem Arbeitsbereich.",
		notOffered: "Dieses Modell wird hier nicht angeboten.",
		signInFirst: "Melde dich erneut bei diesem Anbieter an.",
		providersLine: "Die Modellanbieter, bei denen sich die Sitzungen hier für Modelle anmelden.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
