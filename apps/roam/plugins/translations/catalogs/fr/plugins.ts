// The built-in plugins' titles and descriptions in French, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's French title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "fr",
	plugins: {
		"pi.agent-to-agent": {
			title: "D’agent à agent",
			description:
				"L’agent principal d’une session écrit aux agents des autres sessions de son réseau, les interroge, les arrête et répond à ceux qui lui ont écrit.",
		},
		"pi.auth": {
			title: "Méthodes de connexion",
			description:
				"Les parcours de connexion à des services externes : les tentatives et leurs formulaires, et les retours du navigateur reçus sur l’adresse de rappel propre à Pi.",
		},
		"pi.backup": {
			title: "Sauvegarde",
			description:
				"Les destinations de sauvegarde, les envois et la restauration, et ce qu’une restauration reprend en plus du Pi restauré.",
		},
		"pi.canvas": {
			title: "Canevas",
			description:
				"Des tableaux partagés sur lesquels personnes et agents dessinent ensemble, en direct, avec les curseurs de chacun.",
		},
		"pi.chrome": {
			title: "Cadre de page",
			description:
				"Le cadre de la page : le sélecteur et les tuiles des apps, la page Plugins, les paramètres de la personne, l’apparence et la langue.",
		},
		"pi.coding": {
			title: "Programmation",
			description: "L’app de programmation et ses types d’espaces de travail : les projets et leurs sessions.",
		},
		"pi.commands": {
			title: "Commandes et raccourcis",
			description:
				"Les commandes, la palette de commandes et les raccourcis clavier, avec un éditeur pour les raccourcis de chaque personne.",
		},
		"pi.control": {
			title: "Plugins",
			description:
				"La vue des plugins pour le propriétaire : leur état, Appliquer et Redémarrer, pour les personnes et les agents.",
		},
		"pi.context": {
			title: "Outils de contexte",
			description:
				"Les outils des agents sur leur propre contexte : rechercher et lire les messages antérieurs de leur conversation, et passer la main à un nouveau contexte.",
		},
		"pi.debug": {
			title: "Infos de session",
			description:
				"Infos de session : une vue de débogage d’une session, de ses conversations, de son prompt et de ses outils résolus, une trace de chaque exécution, ses tâches et documents Durable, et l’endroit où elle est stockée.",
		},
		"pi.docs": {
			title: "Documentation",
			description:
				"Explique à chaque agent ce que sont Pi et Pi Roam, et lui permet de lire la documentation de Pi Roam et celle de chaque plugin.",
		},
		"pi.environments": {
			title: "Machines",
			description:
				"L’interface des machines, « Cet appareil » et la règle des machines, les connexions aux machines et les requêtes HTTP envoyées depuis une machine.",
		},
		"pi.files": {
			title: "Fichiers",
			description:
				"Les fichiers d’une machine depuis une session : navigation, aperçus, téléchargements et imports, et les pièces jointes de la zone de saisie.",
		},
		"pi.harness": {
			title: "Environnement d’exécution des agents",
			description:
				"L’environnement d’exécution de l’agent sur le processus de travail d’une session : les outils et composants des types, et les outils d’éléments des agents.",
		},
		"pi.home": {
			title: "Accueil",
			description:
				"L’app d’accueil : l’introduction de Pi Roam, le premier lancement d’un nouveau Pi (un fournisseur de modèles choisi à côté des éléments de Global) et l’accueil habituel (apps, éléments de Global, modèles).",
		},
		"pi.host-bridge": {
			title: "Passerelle des apps de bureau",
			description: "Le côté page du canal vers les apps de bureau et l’interface de Radius.",
		},
		"pi.html-widgets": {
			title: "Widgets HTML",
			description:
				"Les widgets HTML qu’écrivent les agents, chaque version conservée, chacun affiché dans son propre cadre isolé.",
		},
		"pi.layout": {
			title: "Disposition des panneaux",
			description: "La grille de panneaux d’une page : divisions, puces et déplacement des panneaux.",
		},
		"pi.markdown-documents": {
			title: "Documents Markdown",
			description:
				"Les documents Markdown qu’écrivent agents et personnes, chaque version conservée, avec des commentaires envoyés à l’agent de la session.",
		},
		"pi.mcp": {
			title: "Serveurs MCP",
			description:
				"Les serveurs Model Context Protocol auxquels Pi se connecte, leurs connexions et leurs outils, et les serveurs des fichiers mcp.json.",
		},
		"pi.mentions": {
			title: "Mentions",
			description:
				"Les mentions dans la zone de saisie : @ personnes, agents et autres types de mentions, développées pour l’agent à l’envoi.",
		},
		"pi.model-tools": {
			title: "Outils de modèles",
			description:
				"Les outils de génération d’images et de classification des agents, sur les modèles que proposent leurs fournisseurs de modèles.",
		},
		"pi.onboarding": {
			title: "Construire votre Pi",
			description:
				"Une visite de votre vrai Pi pour ses propriétaires : les éléments de Global, une session et son agent, ce qu’il crée, et votre Pi sur votre téléphone. « Visite guidée » l’ouvre depuis l’accueil ou depuis une nouvelle session dans Programmation.",
		},
		"pi.ports": {
			title: "Redirections de port",
			description:
				"Les redirections de port : un programme sur un port d’une machine, joignable à une adresse qui lui est propre, privée ou publique.",
		},
		"pi.preferences": {
			title: "Préférences",
			description:
				"Les valeurs personnelles versionnées, leurs contrôles, et les sections que les plugins ajoutent aux paramètres d’une personne.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Ce qui parvient au prompt des agents : instructions, fichiers AGENTS.md, compétences et modèles de prompt.",
		},
		"pi.providers": {
			title: "Fournisseurs de modèles",
			description: "L’interface des fournisseurs de modèles et ses types, et la provenance des identifiants.",
		},
		"pi.public-address": {
			title: "Adresse publique",
			description:
				"Les noms d’hôte auxquels ce Pi répond en plus de localhost, comme celui pour lequel un proxy inverse ou un tunnel lui transmet les requêtes.",
		},
		"pi.radius": {
			title: "Radius",
			description:
				"La connexion du Pi à Radius : ses modèles, son serveur MCP, ses machines et l’accès à distance via Radius.",
		},
		"pi.roam-mcp": {
			title: "Roam MCP",
			description:
				"Permet de connecter des clients MCP à certains espaces de travail avec un accès limité et révocable.",
		},
		"pi.runner": {
			title: "Exécuteur de sessions",
			description: "Exécute le processus de travail de chaque session dans un processus distinct.",
		},
		"pi.search": {
			title: "Recherche de sessions",
			description:
				"La recherche dans les transcriptions des sessions, à partir d’un index conservé à côté des données du Pi.",
		},
		"pi.secrets": {
			title: "Secrets",
			description:
				"Les valeurs chiffrées, les clés de récupération et la migration entre coffre fichier, trousseau macOS et coffres de plugins.",
		},
		"pi.sessions": {
			title: "Sessions",
			description: "Le type d’espace de travail session et son agent.",
		},
		"pi.shell-env": {
			title: "Environnement du shell",
			description:
				"L’environnement du shell de connexion sur la machine du serveur, suivi au fil des modifications de ses fichiers de démarrage.",
		},
		"pi.sign-in": {
			title: "Connexion",
			description: "Les connexions par jeton, le lien du propriétaire et la page d’invitation.",
		},
		"pi.ssh": {
			title: "Hôtes SSH",
			description: "Les hôtes SSH comme machines : leurs connexions, leurs clés et les alias ssh des propriétaires.",
		},
		"pi.subagents": {
			title: "Sous-agents",
			description:
				"Les sous-agents que lance l’agent d’une session, leurs cartes dans la transcription et le passage à l’un d’eux.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Les dépôts Git pour les revues de gestion de versions : les commits d’une branche depuis qu’elle a quitté la branche par défaut, les modifications non commitées, et leurs différences.",
		},
		"pi.terminals": {
			title: "Terminaux",
			description:
				"Les terminaux d’une session, maintenus en marche par le démon de la machine, avec les outils de terminal des agents.",
		},
		"pi.things": {
			title: "Espaces de travail",
			description:
				"Les pages de la couche des éléments : Paramètres, Partager, les boîtes de dialogue d’ajout, d’invitation, de gestion et de déplacement, les personnes et les groupes.",
		},
		"pi.tools": {
			title: "Outils de programmation",
			description: "Les outils de programmation read, write, edit et bash, et leurs cartes dans la transcription.",
		},
		"pi.transcript": {
			title: "Transcription",
			description:
				"La transcription d’une conversation et la zone de saisie, avec ses boutons, ses complétions et ses pièces jointes.",
		},
		"pi.vcs": {
			title: "Gestion de versions",
			description:
				"Les modifications d’une session sous forme de revue : la pile de la branche de base jusqu’à la copie de travail, les différences, et les commentaires entre les personnes et l’agent. Les backends (Git) viennent d’autres plugins.",
		},
		"pi.translations": {
			title: "Traductions",
			description: "Les textes des plugins intégrés dans d’autres langues que l’anglais.",
		},
	},
};
