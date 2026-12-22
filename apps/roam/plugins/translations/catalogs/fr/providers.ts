// French catalog for pi.providers.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/providers";

/** How `refreshedAt` shows the time. */
const REFRESHED: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How a lifetime shows each unit (see the providers plugin's `lifetime`). */
const HOURS: Intl.NumberFormatOptions = { style: "unit", unit: "hour", unitDisplay: "long" };
const MINUTES: Intl.NumberFormatOptions = { style: "unit", unit: "minute", unitDisplay: "long" };
const SECONDS: Intl.NumberFormatOptions = { style: "unit", unit: "second", unitDisplay: "long" };

/** `seconds` in the largest unit that divides it: "1 heure", "5 minutes", "90 secondes". */
function lifetime(seconds: number): string {
	if (seconds % 3600 === 0) return formatNumber(seconds / 3600, HOURS);
	if (seconds % 60 === 0) return formatNumber(seconds / 60, MINUTES);
	return formatNumber(seconds, SECONDS);
}

/** A list of variables, as this language joins it: one formatter, made once. */
const LIST = new Intl.ListFormat("fr", { type: "conjunction" });

export const catalog = {
	namespace: "pi.providers",
	locale: "fr",
	messages: {
		modelProvider: "Fournisseur de modèles",
		tickRead: "Voir",
		tickUse: "Utiliser",
		tickManage: "Gérer",
		tickConfigure: "Configurer",
		tickSignIn: "Se connecter",
		providerText: (text: string) => text,
		provider: "Fournisseur",
		status: "État",
		signedIn: "Connecté",
		signedInHow: (how: string) => `Connecté · ${how}`,
		methodSubscription: "abonnement",
		methodApiKey: "clé d’API",
		signInAgain: "Se reconnecter",
		finishSignIn: "Terminez d’abord la connexion.",
		models: "Modèles",
		hideModels: "Masquer les modèles",
		noModels: "Aucun modèle pour ce compte.",
		modelsUnlisted: "Impossible de lister les modèles de ce fournisseur pour le moment.",
		modelsRefreshedLabel: "Dernière actualisation des modèles",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Pas encore",
		refreshModels: "Actualiser les modèles",
		refreshFailed: "Impossible d’actualiser les modèles. Réessayez plus tard.",
		noCatalog: "La liste des modèles de ce fournisseur ne peut pas être actualisée.",
		promptCache: "Cache de prompt",
		cacheRetention: "Conservation du cache",
		retentionShort: "Courte",
		retentionLong: "Longue",
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Garder le cache actif",
		keepWarmHint:
			"Actualise le cache d’une conversation avant son expiration, quand cela coûte moins cher que de le réécrire.",
		model: "Modèle",
		modelSkeleton: "Nom du modèle",
		chooseModel: "Choisir un modèle",
		noModel: "Aucun modèle choisi",
		noModelRow: "Aucun modèle",
		search: "Rechercher des modèles",
		noneFound: "Aucun modèle trouvé.",
		notAvailable: "Non disponible ici",
		noProviders:
			"Aucun modèle disponible. Les modèles viennent d’un fournisseur de modèles de cet emplacement ou d’un emplacement supérieur",
		noModelsHere:
			"Aucun modèle disponible. Les modèles viennent d’un fournisseur de modèles de cet emplacement ou d’un emplacement supérieur.",
		addProvider: "Ajouter un fournisseur de modèles",
		noModelsNotice: (noProviders: string) =>
			`${noProviders}. Tant qu’aucun n’est ajouté, les messages restent sans réponse.`,
		modelGone: (model: string) =>
			`${model} n’est plus disponible. Les messages restent sans réponse tant que vous ne choisissez pas un autre modèle.`,
		thinkingLevel: "Niveau de réflexion",
		changeModel: "Changer de modèle…",
		thinkingLevelCommand: "Niveau de réflexion…",
		modelThinkingLevel: "Modifier la réflexion du modèle",
		noModelChosen: "Aucun modèle choisi pour l’instant.",
		noThinkingLevels: "Ce modèle n’a pas de niveaux de réflexion.",
		thinking: "Réflexion",
		pickedModel: (name: string, provider: string) => `Modèle : ${name} (${provider})`,
		pickedLevel: (level: string) => `Niveau de réflexion : ${level}`,
		modelsTitle: "Modèles",
		modelMention: "modèle",
		thinkingTitle: "Niveaux de réflexion",
		thinkingMention: "niveau de réflexion",
		noAttempt:
			"Cette tentative de connexion ne vous appartient pas, a déjà été utilisée ou a expiré. Réessayez de vous connecter.",
		notInSession: "Vous n’avez pas accès à cette session.",
		modelsUnavailable: "Vous n’avez pas accès à ces modèles.",
		notPresent: "Vous n’êtes pas dans cet espace de travail.",
		notOffered: "Ce modèle n’est pas proposé ici.",
		signInFirst: "Reconnectez-vous à ce fournisseur.",
		checkName: "Utilisez un nom de fournisseur de 1 à 200 caractères, sans caractères de contrôle.",
		checkSchema: (problem: string) => `Cette configuration de fournisseur n’est pas valide : ${problem}`,
		checkOauthIgnored: '"oauth" est ignoré. Connectez-vous plutôt avec OAuth dans l’app.',
		checkAppKeys: "Définissez la clé via « Se connecter » et les en-têtes sous En-têtes, pas dans la configuration.",
		checkAdminLiteral:
			'N’importe qui sur cette machine peut lire ce fichier. Utilisez plutôt "$NAME" ou "!command" pour la clé.',
		checkModelTwice: (at: number) => `Le modèle ${at} figure deux fois.`,
		checkModelKey: "Définissez la clé sur le fournisseur, pas sur un modèle ni sur un remplacement.",
		checkModelHeaders:
			"Les en-têtes d’un modèle n’acceptent que des valeurs simples. Définissez plutôt une variable ou une commande sur le fournisseur.",
		checkRadiusRoute:
			"L’adresse et l’API de Radius sont fournies avec sa connexion et ne peuvent pas être modifiées.",
		checkEmpty: 'Indiquez "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" ou "authHeader".',
		checkModelApi: (at: number) => `Le modèle ${at} utilise une API que ce fournisseur ne prend pas en charge.`,
		checkNoModels: 'Listez au moins un modèle sous "models".',
		checkCompatibleApi:
			'Définissez "api" sur le fournisseur ou sur chaque modèle avec l’une de ces API : openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.',
		checkNoAddress: 'Définissez "baseUrl" sur le fournisseur ou sur chaque modèle.',
		checkAddress: "Saisissez une adresse qui commence par http:// ou https://.",
		compatibleName: "Point de terminaison compatible",
		compatibleKey: "Clé d’API",
		noModelsRefresh:
			"Ce point de terminaison n’a pas de liste de modèles à actualiser. Ajoutez ses modèles dans ses paramètres.",
		composeNoApi: (model: string) =>
			`Le modèle ${model} n’a pas de "api". Définissez-le sur le modèle ou sur le fournisseur.`,
		composeNoAddress: (model: string) =>
			`Le modèle ${model} n’a pas de "baseUrl". Définissez-le sur le modèle ou sur le fournisseur.`,
		keyMissing: (...names: string[]) =>
			`La clé utilise ${LIST.format(names)}, qui ${names.length === 1 ? "n’est pas défini" : "ne sont pas définis"} dans le shell de connexion.`,
		keyFailed: "La commande de la clé a échoué.",
		keyStopped: "Les variables du shell de connexion ne peuvent pas être lues pour le moment.",
		headerMissing: (header: string, ...names: string[]) =>
			`L’en-tête ${header} utilise ${LIST.format(names)}, qui ${names.length === 1 ? "n’est pas défini" : "ne sont pas définis"} dans le shell de connexion.`,
		headerFailed: (header: string) => `La commande de l’en-tête ${header} a échoué.`,
		keySlow: "La lecture de la clé a pris trop de temps. Réessayez.",
		configStale: "La configuration de ce modèle a changé entre-temps. Réessayez.",
		keySwitched: "La clé a changé pendant la requête. Réessayez.",
		addressChanged: "L’adresse du fournisseur a changé. Reconnectez-vous.",
		keyNotEnough: "Ce fournisseur nécessite plus qu’une clé. Connectez-vous depuis l’app.",
		authHeaderNoKey: "L’en-tête Bearer nécessite une clé.",
		ownersOnly:
			"Seul un propriétaire peut modifier ce fournisseur, car sa clé ou un en-tête utilise une variable ou une commande.",
		headerReference: "Seul un propriétaire peut utiliser une variable ou une commande, sous Clé.",
		keyValueLiteral: 'Saisissez ici "$NAME" ou "!command". Pour saisir la clé elle-même, utilisez « Se connecter ».',
		changedMeanwhile: "Ce fournisseur a été modifié entre-temps. Rechargez et réessayez.",
		signInAtAddress: "Ce fournisseur a sa propre adresse. Reconnectez-vous depuis ses paramètres.",
		checkModelId: (model: string) => `L’ID du modèle doit être ${model}.`,
		keptField: (file: string) => `Défini dans le fichier ${file} de ce Pi. Modifiez ce fichier pour le changer.`,
		keyInFile: (file: string) =>
			`La clé de ce fournisseur est définie dans ${file}, vous ne pouvez donc pas vous connecter ici. Modifiez ce fichier pour la changer.`,
		keeperWaiting: "Ce fournisseur ne peut pas être chargé pour le moment, il n’a donc pas été modifié.",
		keptPending:
			"L’entrée de ce fournisseur dans models.json n’est pas en vigueur. Exécutez `pi-roam config check` pour savoir pourquoi.",
		configNoLongerFits:
			"La configuration de ce fournisseur n’est plus valide après une mise à jour. Corrigez-la avec « Modifier en JSON ».",
		connection: "Connexion",
		advanced: "Avancé",
		retryRead: "Recharger les valeurs",
		savedReadFailed: "Enregistré, mais les valeurs mises à jour n’ont pas pu être chargées.",
		details: "Détails",
		copied: "Copié",
		signInNeeded: "Connexion requise",
		loading: "Chargement…",
		positiveInteger: "Saisissez un nombre entier supérieur à 0.",
		requiredName: "Saisissez un nom.",
		removeModelHint: (name: string) =>
			`Retirer ${name} de ce fournisseur pour toutes les personnes qui l’utilisent ?`,
		removeHeaderHint: (name: string) =>
			`Les requêtes vers ce fournisseur n’incluront plus l’en-tête ${name} configuré.`,
		address: "Adresse",
		providerDefault: "Valeur par défaut du fournisseur",
		addressHint:
			"Les requêtes sont envoyées à cette adresse au lieu de celle du fournisseur. Laissez vide pour utiliser celle du fournisseur.",
		addressHintCompatible: "L’adresse du serveur et l’API qu’il utilise.",
		api: "API",
		headers: "En-têtes",
		noHeaders: "Aucun en-tête.",
		headerName: "Nom",
		headerValue: "Valeur",
		removeHeader: "Retirer",
		headerSet: "Défini",
		fromCommand: "Depuis une commande",
		fromVariables: (names: readonly string[]) => `Depuis ${LIST.format(names)}`,
		bearerHeader: "En-tête Bearer",
		bearerHeaderHint: "Envoie la clé sous la forme Authorization: Bearer.",
		editAsJson: "Modifier en JSON",
		editAsJsonHint: "Configuration en JSON, sans la clé ni les en-têtes",
		notJson: (problem: string) => `JSON non valide : ${problem}`,
		jsonNotObject: "Saisissez un objet JSON contenant les champs du fournisseur.",
		save: "Enregistrer",
		key: "Clé",
		keyStored: "Connecté",
		keyNone: "Non définie. Connectez-vous pour en ajouter une.",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Valeur de la clé",
		keyValueHint:
			'Saisissez "$NAME" pour utiliser une variable du shell de connexion, ou "!command" pour exécuter une commande sur le serveur. Les deux sont lus à chaque requête. Pour saisir la clé elle-même, utilisez « Se connecter ».',
		headerValues: "Valeurs des en-têtes",
		resetReasoning: "Réinitialiser le raisonnement",
		apiInherited: "Identique au point de terminaison",
		fieldImages: "Accepte les images",
		pricesHint: "Prix par million de tokens. Laissez un champ vide s’il n’a pas de prix.",
		priceInput: "Entrée",
		priceOutput: "Sortie",
		priceCacheRead: "Lectures du cache",
		priceCacheWrite: "Écritures du cache",
		checkNumbers:
			"Saisissez des nombres entiers supérieurs à 0 pour la fenêtre de contexte et la sortie max., et des nombres supérieurs ou égaux à 0 pour les prix.",
		anyKeyHint: "Un serveur local accepte n’importe quelle clé.",
		addModel: "Ajouter un modèle",
		addedHere: "Ajouté manuellement, absent du catalogue du fournisseur.",
		removeModel: "Retirer le modèle",
		reset: "Réinitialiser",
		defaultValue: (value: string) => `Par défaut : ${value}`,
		fieldId: "ID",
		fieldName: "Nom",
		fieldContextWindow: "Fenêtre de contexte",
		fieldMaxTokens: "Sortie max.",
		fieldReasoning: "Raisonnement",
		fieldInput: "Entrée",
		needsModel: "La configuration de ce fournisseur a changé. Réessayez.",
		notConfigurable: "Ce fournisseur de modèles n’a pas de configuration ici.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
