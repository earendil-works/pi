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
		modelsUnlisted: "Impossible de lister ses modèles pour le moment.",
		modelsRefreshedLabel: "Dernière actualisation des modèles",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Pas encore",
		refreshModels: "Actualiser les modèles",
		refreshFailed: "Impossible d’actualiser les modèles. Réessayez plus tard.",
		noCatalog: "Les modèles de ce fournisseur ne sont pas actualisés ici.",
		promptCache: "Cache de prompt",
		cacheRetention: "Conservation du cache",
		retentionShort: "Courte",
		retentionLong: "Longue",
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Garder le cache actif",
		keepWarmHint:
			"Actualise le cache d’une conversation avant son expiration, tant que cela coûte moins cher que de le réécrire.",
		model: "Modèle",
		modelSkeleton: "Nom du modèle",
		chooseModel: "Choisir un modèle",
		noModel: "Aucun modèle choisi",
		noModelRow: "Aucun modèle",
		search: "Rechercher des modèles",
		noneFound: "Aucun modèle trouvé.",
		notAvailable: "Non disponible ici",
		noProviders:
			"Aucun modèle ici : ils viennent d’un fournisseur de modèles de cet espace de travail ou d’un niveau supérieur",
		noModelsHere:
			"Aucun modèle ici : ils viennent d’un fournisseur de modèles de cet emplacement ou d’un niveau supérieur.",
		addProvider: "Ajouter un fournisseur de modèles",
		noModelsNotice: (noProviders: string) =>
			`${noProviders}. Les messages restent sans réponse tant qu’aucun fournisseur n’en propose.`,
		modelGone: (model: string) =>
			`${model} n’est plus proposé ici : les messages restent sans réponse tant qu’aucun autre modèle n’est choisi.`,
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
		notInSession: "Rien de cette session ne vous est accessible.",
		modelsUnavailable: "Les modèles d’ici ne vous sont pas accessibles.",
		notPresent: "Vous n’êtes pas dans cet espace de travail.",
		notOffered: "Ce modèle n’est pas proposé ici.",
		signInFirst: "Reconnectez-vous à ce fournisseur.",
		checkName: "Nom de fournisseur non valide : 1 à 200 caractères, sans caractères de contrôle.",
		checkSchema: (problem: string) => `Entrée de fournisseur pi non valide : ${problem}`,
		checkOauthIgnored: "Les connexions OAuth se font dans l’app : oauth n’est pas appliqué.",
		checkAppKeys:
			"Définissez la clé via « Se connecter » et les en-têtes dans leurs lignes, pas dans la configuration.",
		checkAdminLiteral:
			'Une clé dans un fichier que n’importe qui sur cette machine peut lire : utilisez plutôt "$NAME" ou "!command".',
		checkModelTwice: (at: number) => `Le modèle ${at} figure deux fois.`,
		checkModelKey: "Un modèle ou un remplacement ne prend pas de clé : définissez-la sur le fournisseur.",
		checkModelHeaders:
			"Les en-têtes d’un modèle prennent des valeurs simples : une variable ou une commande se définit sur le fournisseur.",
		checkRadiusRoute:
			"L’adresse de Radius est fournie avec sa connexion : baseUrl et api ne peuvent pas être définis.",
		checkEmpty: 'Indiquez "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" ou "authHeader".',
		checkModelApi: (at: number) => `Modèle ${at} : pi ne peut pas envoyer de requêtes à cette API ici.`,
		checkNoModels: "Ne liste aucun modèle.",
		checkCompatibleApi:
			"Utilise l’une de ces API : openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.",
		checkNoAddress: "Nécessite une adresse (baseUrl), sur le fournisseur ou sur chaque modèle.",
		checkAddress: "Une adresse commence par http:// ou https://.",
		compatibleName: "Point de terminaison compatible",
		compatibleKey: "Clé d’API",
		noModelsRefresh:
			"Les modèles de ce point de terminaison viennent de sa configuration : ajoutez-les dans ses paramètres.",
		composeNoApi: (model: string) => `Modèle ${model} : aucun "api", ni sur le fournisseur ni sur le modèle.`,
		composeNoAddress: (model: string) => `Modèle ${model} : aucun "baseUrl", ni sur le fournisseur ni sur le modèle.`,
		keyMissing: (...names: string[]) =>
			`Sa clé est lue dans ${LIST.format(names)}, qui ${names.length === 1 ? "n’est pas défini" : "ne sont pas définis"} dans le shell de connexion.`,
		keyFailed: "La commande de sa clé a échoué.",
		keyStopped: "Les variables du shell de connexion ne peuvent pas être lues pour le moment.",
		headerMissing: (header: string, ...names: string[]) =>
			`L’en-tête ${header} est lu dans ${LIST.format(names)}, qui ${names.length === 1 ? "n’est pas défini" : "ne sont pas définis"} dans le shell de connexion.`,
		headerFailed: (header: string) => `La commande de l’en-tête ${header} a échoué.`,
		keySlow: "La lecture de sa clé a pris trop de temps.",
		configStale: "La configuration de ce modèle a changé entre-temps. Réessayez.",
		keySwitched: "Sa clé a changé pendant la requête. Réessayez.",
		addressChanged: "Reconnectez-vous : son adresse a changé.",
		keyNotEnough: "Ce fournisseur nécessite plus qu’une clé : connectez-vous dans l’app.",
		authHeaderNoKey: "L’en-tête Bearer nécessite une clé.",
		ownersOnly:
			"Seul un propriétaire peut modifier ce fournisseur : sa clé ou un en-tête lit une variable ou exécute une commande.",
		headerReference: "Seul un propriétaire peut définir une variable ou une commande, sous Clé.",
		keyValueLiteral:
			"Une valeur de clé lit une variable ou exécute une commande : saisissez une clé via « Se connecter ».",
		changedMeanwhile: "Modifié entre-temps : rechargez.",
		signInAtAddress: "Connectez-vous pour son adresse dans ses paramètres.",
		checkModelId: (model: string) => `L’ID du modèle doit être ${model}.`,
		keptField: (file: string) => `Défini dans le fichier ${file} de ce Pi : modifiez ce fichier pour le changer.`,
		keyInFile: (file: string) => `Sa clé est définie dans ${file} : pas de connexion ici.`,
		keeperWaiting: "Son fournisseur ne peut pas être chargé pour le moment : conservé tel quel.",
		keptPending: "Son entrée dans models.json n’est pas en vigueur pour le moment : voir `pi-roam config check`.",
		configNoLongerFits: "Sa configuration ne correspond plus : modifiez-la en JSON.",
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
			"Les requêtes sont envoyées ici au lieu de l’adresse propre du fournisseur. Vide : celle du fournisseur.",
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
		editAsJsonHint: "L’entrée de fournisseur de pi, sans la clé ni les en-têtes du fournisseur",
		notJson: (problem: string) => `JSON non valide : ${problem}`,
		jsonNotObject: "Entrée de fournisseur non valide : il faut un objet contenant ses champs.",
		save: "Enregistrer",
		key: "Clé",
		keyStored: "Connecté",
		keyNone: "Aucune : connectez-vous",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Valeur de la clé",
		keyValueHint:
			'"$NAME" lit une variable du shell de connexion, "!command" exécute une commande sur le serveur, à chaque requête. Une clé saisie telle quelle passe par « Se connecter ».',
		headerValues: "Valeurs des en-têtes",
		resetReasoning: "Réinitialiser le raisonnement",
		apiInherited: "Celle du point de terminaison",
		fieldImages: "Accepte les images",
		pricesHint: "Prix par million de tokens ; vide : aucun.",
		priceInput: "Entrée",
		priceOutput: "Sortie",
		priceCacheRead: "Lectures du cache",
		priceCacheWrite: "Écritures du cache",
		checkNumbers:
			"La fenêtre de contexte et la sortie max. sont des nombres entiers supérieurs à 0, un prix est un nombre supérieur ou égal à 0.",
		anyKeyHint: "Un serveur local accepte n’importe quelle clé.",
		addModel: "Ajouter un modèle",
		addedHere: "Ajouté ici : absent du catalogue du fournisseur.",
		removeModel: "Retirer le modèle",
		reset: "Réinitialiser",
		defaultValue: (value: string) => `Par défaut : ${value}`,
		fieldId: "ID",
		fieldName: "Nom",
		fieldContextWindow: "Fenêtre de contexte",
		fieldMaxTokens: "Sortie max.",
		fieldReasoning: "Raisonnement",
		fieldInput: "Entrée",
		needsModel: "La connexion de ce fournisseur se fait par modèle : mise à jour nécessaire.",
		notConfigurable: "Ce fournisseur de modèles n’a pas de configuration ici.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
