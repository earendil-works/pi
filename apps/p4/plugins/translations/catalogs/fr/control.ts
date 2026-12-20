// French catalog for pi.control.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/control";

export const catalog = {
	namespace: "pi.control",
	locale: "fr",
	messages: {
		noWork:
			"Pour appliquer des modifications, redémarrer, activer ou désactiver des plugins et modifier les sources de plugins, les agents de cette session ont besoin du droit Travailler sur Cet appareil.",
		notStartable: (problems: string) =>
			`Pas de redémarrage : le serveur ne démarrerait pas avec le code source dans son état actuel ; il continue de tourner. ${problems}`,
		olderBase:
			"Pas de redémarrage : le serveur exécute une base plus ancienne que son plugin de contrôle ; il continue de tourner. " +
			"Redémarrez-le une fois depuis un terminal sur sa machine avec pi-roam restart.",
		policyRefuses: (problems: string) =>
			`Pas de redémarrage : la stratégie de l’appareil contient un problème qui ferait échouer le démarrage, le serveur continue donc de tourner.\n${problems}`,
		cardApplying: "Application des modifications de plugins",
		cardApplied: "Modifications de plugins appliquées",
		cardApplyFailed: "Échec de l’application",
		cardApplies: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Modifications" : "modifications"} de plugins appliquées`
				: `${place === "first" ? "Modifications" : "modifications"} de plugins appliquées ${formatNumber(count)} fois`,
		cardRestarting: "Redémarrage du serveur",
		cardRestarted: "Serveur redémarré",
		cardRestartFailed: "Échec du redémarrage",
		cardRestarts: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Serveur" : "serveur"} redémarré`
				: `${place === "first" ? "Serveur" : "serveur"} redémarré ${formatNumber(count)} fois`,
		cardConfigReading: "Lecture de la configuration",
		cardConfigRead: "Configuration lue",
		cardConfigFailed: "Échec de la lecture de la configuration",
		cardConfigReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Configuration" : "configuration"} lue`
				: `${place === "first" ? "Configuration" : "configuration"} lue ${formatNumber(count)} fois`,
		cardListing: "Récupération de la liste des plugins",
		cardListed: "Liste des plugins récupérée",
		cardListFailed: "Échec de la récupération de la liste des plugins",
		cardLists: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Liste" : "liste"} des plugins récupérée`
				: `${place === "first" ? "Liste" : "liste"} des plugins récupérée ${formatNumber(count)} fois`,
		cardErrorsReading: "Lecture des erreurs de page",
		cardErrorsRead: "Erreurs de page lues",
		cardErrorsFailed: "Échec de la lecture des erreurs de page",
		cardErrorsReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Erreurs" : "erreurs"} de page lues`
				: `${place === "first" ? "Erreurs" : "erreurs"} de page lues ${formatNumber(count)} fois`,
		cardTurningOn: (plugin: string) => `Activation de ${plugin}`,
		cardTurningOnMany: (count: number) => `Activation de ${formatNumber(count)} plugins`,
		cardTurningOff: (plugin: string) => `Désactivation de ${plugin}`,
		cardTurningOffMany: (count: number) => `Désactivation de ${formatNumber(count)} plugins`,
		cardTurnedOn: (plugin: string) => `${plugin} activé`,
		cardTurnedOnMany: (count: number) => `${formatNumber(count)} plugins activés`,
		cardTurnedOff: (plugin: string) => `${plugin} désactivé`,
		cardTurnedOffMany: (count: number) => `${formatNumber(count)} plugins désactivés`,
		cardSwitching: "Activation ou désactivation de plugins",
		cardSwitched: "Plugins activés ou désactivés",
		cardSwitchFailed: "Échec de l’activation ou de la désactivation",
		cardSwitches: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Plugins" : "plugins"} activés ou désactivés`
				: `${place === "first" ? "Plugins" : "plugins"} activés ou désactivés ${formatNumber(count)} fois`,
		cardSourcesReading: "Lecture des sources de plugins",
		cardSourcesRead: "Sources de plugins lues",
		cardSourcesFailed: "Échec de la lecture des sources de plugins",
		cardSourcesReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Sources" : "sources"} de plugins lues`
				: `${place === "first" ? "Sources" : "sources"} de plugins lues ${formatNumber(count)} fois`,
		cardChecking: "Recherche de mises à jour de plugins",
		cardChecked: "Recherche de mises à jour de plugins effectuée",
		cardCheckFailed: "Échec de la recherche de mises à jour de plugins",
		cardChecks: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Recherche" : "recherche"} de mises à jour de plugins effectuée`
				: `${place === "first" ? "Recherche" : "recherche"} de mises à jour de plugins effectuée ${formatNumber(count)} fois`,
		cardInstalling: "Installation d’un plugin",
		cardInstalled: "Plugin installé",
		cardInstallFailed: "Échec de l’installation",
		cardInstalls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Plugin" : "plugin"} installé`
				: `${place === "first" ? "Plugins" : "plugins"} installés ${formatNumber(count)} fois`,
		cardRemoving: "Retrait d’une source de plugins",
		cardRemoved: "Source de plugins retirée",
		cardRemoveFailed: "Échec du retrait",
		cardRemovals: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Source" : "source"} de plugins retirée`
				: `${place === "first" ? "Sources" : "sources"} de plugins retirées ${formatNumber(count)} fois`,
		cardUpdating: "Mise à jour des plugins",
		cardUpdated: "Plugins mis à jour",
		cardUpdateFailed: "Échec de la mise à jour",
		cardUpdates: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Plugins" : "plugins"} mis à jour`
				: `${place === "first" ? "Plugins" : "plugins"} mis à jour ${formatNumber(count)} fois`,
		cardRetrying: "Nouvelle tentative pour une source de plugins",
		cardRetried: "Nouvelle tentative effectuée pour une source de plugins",
		cardRetryFailed: "Échec de la nouvelle tentative",
		cardRetries: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Nouvelle" : "nouvelle"} tentative effectuée pour une source de plugins`
				: `${place === "first" ? "Nouvelle" : "nouvelle"} tentative effectuée ${formatNumber(count)} fois pour des sources de plugins`,
		cardInstallingSource: (source: string) => `Installation de ${source}`,
		cardInstalledSource: (source: string) => `${source} installé`,
		cardRemovingSource: (source: string) => `Retrait de ${source}`,
		cardRemovedSource: (source: string) => `${source} retiré`,
		cardUpdatingSource: (source: string) => `Mise à jour de ${source}`,
		cardUpdatedSource: (source: string) => `${source} mis à jour`,
		cardRetryingSource: (source: string) => `Nouvelle tentative pour ${source}`,
		cardRetriedSource: (source: string) => `Nouvelle tentative effectuée pour ${source}`,
		cardMaking: "Création d’un nouveau plugin",
		cardMade: "Nouveau plugin créé",
		cardMakeFailed: "Échec de la création du plugin",
		cardMakes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Nouveau" : "nouveau"} plugin créé`
				: `${formatNumber(count)} nouveaux plugins créés`,
		itemPluginChanges: "Modifications de plugins",
		itemServer: "Le serveur",
		itemApplied: "Appliquées",
		itemRestarted: "Redémarré",
		itemOn: "Activé",
		itemOff: "Désactivé",
		itemInstalled: "Installation effectuée",
		itemRemoved: "Retrait effectué",
		itemUpdated: "Mise à jour effectuée",
		itemRetried: "Nouvelle tentative effectuée",
		itemAllSources: "Toutes les sources de plugins",
		itemSource: "Une source de plugins",
		itemWorking: "En cours",
		itemFailed: "Échec",
		itemPlugins: "Plugins",
		itemOpenPlugins: "Ouvrir Plugins",
		toolsTitle: "Outils de plugins",
		toolsNote:
			"Les agents peuvent modifier ce qui s’exécute sur ce Pi. Ces outils nécessitent le droit Travailler sur Cet appareil.",
		toolsHidden: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de plugins.",
		groupRuntime: "Serveur et diagnostic",
		groupPlugins: "Plugins installés",
		groupSources: "Sources et mises à jour",
		toolApply: "Appliquer les modifications de plugins",
		toolApplyLine: "Charge les plugins modifiés sur le serveur et dans chaque session.",
		toolRestart: "Redémarrer le serveur",
		toolRestartLine: "Interrompt brièvement le travail dans chaque session.",
		toolConfig: "Lire la configuration",
		toolErrors: "Lire les erreurs de page",
		toolErrorsLine: "Indique aussi qui a signalé chaque erreur.",
		toolList: "Lister les plugins",
		toolSwitch: "Activer et désactiver des plugins",
		toolSources: "Lister les sources de plugins",
		toolCheckUpdates: "Rechercher des mises à jour",
		toolInstall: "Installer des plugins",
		toolInstallLine: "Leur code serveur s’exécute avec un accès à tout Pi.",
		toolRemove: "Retirer des sources de plugins",
		toolRemoveLine: "Arrête les plugins mais conserve leurs données.",
		toolUpdate: "Mettre à jour les plugins",
		toolRetry: "Réessayer une installation échouée",
		toolNew: "Créer un plugin",
		toolNewLine: "Dans un nouveau dossier sur la machine du serveur.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
