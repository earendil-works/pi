// The built-in plugins' titles and descriptions in French, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's French title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "fr",
	plugins: {
		"pi.agent-to-agent": {
			title: "D’agent à agent",
			description:
				"Permet à l’agent principal d’une session d’écrire aux agents des autres sessions de son réseau d’agents, de leur poser des questions, de les arrêter et de répondre à ceux qui lui ont écrit.",
		},
		"pi.auth": {
			title: "Méthodes de connexion",
			description:
				"La connexion aux services externes, comme les fournisseurs de modèles, les serveurs MCP et Radius : le formulaire de connexion et le retour du navigateur vers Pi.",
		},
		"pi.backup": {
			title: "Sauvegarde",
			description:
				"Sauvegarde les sessions et les données de ce Pi dans un dossier sur l’une de ses machines ou dans Radius, et restaure un nouveau Pi à partir d’une sauvegarde.",
		},
		"pi.canvas": {
			title: "Canevas",
			description:
				"Des tableaux partagés sur lesquels personnes et agents dessinent ensemble, en direct, avec les curseurs de chacun.",
		},
		"pi.chrome": {
			title: "Cadre de page",
			description:
				"Le sélecteur et les tuiles des apps, la page Plugins et les paramètres propres à chaque personne, comme l’apparence et la langue.",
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
				"Permet aux propriétaires et aux agents de voir l’état de chaque plugin, d’ajouter des plugins depuis npm, Git ou un dossier, d’appliquer les modifications et de redémarrer Pi.",
		},
		"pi.context": {
			title: "Outils de contexte",
			description:
				"Les outils des agents pour leur propre contexte : rechercher et lire les messages antérieurs de leur conversation, et passer la main à un nouveau contexte.",
		},
		"pi.debug": {
			title: "Infos de session",
			description:
				"Une vue de débogage d’une session : ses conversations, son prompt et ses outils résolus, une trace de chaque exécution, ses tâches et documents Durable, et l’endroit où elle est stockée.",
		},
		"pi.docs": {
			title: "Documentation",
			description:
				"Explique à chaque agent ce que sont Pi et Pi Roam, et lui permet de lire la documentation de Pi Roam et celle de chaque plugin.",
		},
		"pi.environments": {
			title: "Machines",
			description:
				"Les machines sur lesquelles travaillent les sessions, dont « Cet appareil » : qui peut utiliser une machine, ses connexions et les requêtes HTTP envoyées depuis celle-ci.",
		},
		"pi.files": {
			title: "Fichiers",
			description:
				"Les fichiers d’une machine depuis une session : navigation, aperçus, téléchargements et imports, et les pièces jointes de la zone de saisie.",
		},
		"pi.harness": {
			title: "Environnement d’exécution des agents",
			description:
				"Exécute les agents d’une session et leur donne leurs outils : ceux qu’ajoute chaque type, et ceux qui servent à travailler avec les éléments et les emplacements.",
		},
		"pi.home": {
			title: "Accueil",
			description:
				"L’app Accueil : sur un nouveau Pi, l’introduction de Pi Roam et le choix d’un fournisseur de modèles ; ensuite, les apps, les éléments de Global et les modèles.",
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
				"Les documents Markdown que les agents et les personnes modifient ensemble en direct, avec des commentaires envoyés à l’agent de la session.",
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
				"Les outils de génération d’images et de classification des agents, qui utilisent les modèles que proposent leurs fournisseurs de modèles.",
		},
		"pi.onboarding": {
			title: "Construire votre Pi",
			description:
				"Une visite guidée de votre Pi pour ses propriétaires : les éléments de Global, une session et son agent, ce que l’agent crée, et votre Pi sur votre téléphone. Lancez-la depuis sa tuile dans Accueil ou avec « Visite guidée » dans une nouvelle session de Programmation.",
		},
		"pi.ports": {
			title: "Redirections de port",
			description:
				"Donne à un programme qui écoute sur un port d’une machine sa propre adresse, privée ou publique.",
		},
		"pi.preferences": {
			title: "Préférences",
			description:
				"Les paramètres propres à chaque personne, comme le thème et la langue, qui la suivent dans chaque navigateur où elle se connecte. Les plugins peuvent en ajouter d’autres.",
		},
		"pi.prompt": {
			title: "Prompt",
			description:
				"Ce qui parvient au prompt des agents : instructions, fichiers AGENTS.md, compétences et modèles de prompt.",
		},
		"pi.providers": {
			title: "Fournisseurs de modèles",
			description:
				"Connecte Pi aux modèles d’un fournisseur avec un abonnement ou une clé d’API, ou le relie à un point de terminaison compatible à n’importe quelle adresse.",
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
			description: "Les hôtes SSH comme machines : leurs connexions, leurs clés et les alias SSH des propriétaires.",
		},
		"pi.subagents": {
			title: "Sous-agents",
			description:
				"Les sous-agents que lance l’agent d’une session : leurs cartes dans la transcription, et le passage à la conversation d’un sous-agent.",
		},
		"pi.git": {
			title: "Git",
			description:
				"Lit les dépôts Git pour le panneau Modifications : les commits d’une branche depuis qu’elle a quitté la branche par défaut, les modifications non commitées et leurs différences.",
		},
		"pi.terminals": {
			title: "Terminaux",
			description:
				"Les terminaux d’une session, maintenus en marche par le démon de la machine, avec les outils de terminal des agents.",
		},
		"pi.things": {
			title: "Espaces de travail",
			description:
				"Les paramètres et le partage des espaces de travail et des éléments, les boîtes de dialogue d’ajout, d’invitation, de gestion et de déplacement, et les personnes et les groupes.",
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
				"Les modifications d’une session sous forme de revue : la pile de la branche de base jusqu’à la copie de travail, les différences, et les commentaires entre les personnes et l’agent. Les backends comme Git viennent d’autres plugins.",
		},
		"pi.translations": {
			title: "Traductions",
			description: "Les textes des plugins intégrés dans d’autres langues que l’anglais.",
		},
	},
};
