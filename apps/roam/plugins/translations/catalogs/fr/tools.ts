// French catalog for pi.tools.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/tools";

export const catalog = {
	namespace: "pi.tools",
	locale: "fr",
	messages: {
		kindTitle: "Outils de programmation",
		hiddenLine: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de programmation.",
		tickRead: "Voir les outils activés et leurs limites",
		tickUse: "Utiliser les outils activés",
		tickEdit: "Activer ou désactiver les outils et modifier leurs limites",
		toolsNote:
			"Les agents lisent, écrivent et modifient des fichiers et exécutent des commandes sur la machine où travaille leur session.",
		toolRead: "Lire des fichiers",
		toolWrite: "Écrire des fichiers",
		toolEdit: "Modifier des fichiers",
		toolBash: "Exécuter des commandes",
		toolBashLine: "Peut aussi modifier des fichiers.",
		outputLimits: "Limites de sortie",
		maxLines: "Lignes",
		maxBytes: "Taille",
		limitsNote:
			"Les lectures de fichiers et les commandes renvoient une sortie dans ces limites. Les commandes affichent les dernières lignes et enregistrent la sortie complète dans un fichier.",
		lines: (count: number) => (count <= 1 ? `${formatNumber(count)} ligne` : `${formatNumber(count)} lignes`),
		kilobytes: (count: number) => `${formatNumber(count)} Ko`,
		cardRunning: (command: string) => `Exécution de ${command}`,
		cardRan: (command: string) => `${command} exécuté`,
		cardSearching: (command: string) => `Recherche avec ${command}`,
		cardSearched: (command: string) => `Recherche effectuée avec ${command}`,
		cardReading: (file: string) => `Lecture de ${file}`,
		cardRead: (file: string) => `${file} lu`,
		cardWriting: (file: string) => `Écriture de ${file}`,
		cardWrote: (file: string) => `${file} écrit`,
		cardEditing: (file: string) => `Modification de ${file}`,
		cardEdited: (file: string) => `${file} modifié`,
		cardReadingNothing: "Lecture d’un fichier",
		cardReadNothing: "Fichier lu",
		cardWritingNothing: "Écriture d’un fichier",
		cardWroteNothing: "Fichier écrit",
		cardEditingNothing: "Modification d’un fichier",
		cardEditedNothing: "Fichier modifié",
		ranCommands: (count: number, place: "first" | "later") =>
			count <= 1
				? `${place === "first" ? "Commande" : "commande"} exécutée`
				: `${formatNumber(count)} commandes exécutées`,
		readFiles: (count: number, place: "first" | "later") =>
			count <= 1 ? `${place === "first" ? "Fichier" : "fichier"} lu` : `${formatNumber(count)} fichiers lus`,
		wroteFiles: (count: number, place: "first" | "later") =>
			count <= 1 ? `${place === "first" ? "Fichier" : "fichier"} écrit` : `${formatNumber(count)} fichiers écrits`,
		editedFiles: (count: number, place: "first" | "later") =>
			count <= 1
				? `${place === "first" ? "Fichier" : "fichier"} modifié`
				: `${formatNumber(count)} fichiers modifiés`,
		readLines: (from: number, to: number) => `Lignes ${from}–${to}`,
		readFrom: (from: number) => `À partir de la ligne ${from}`,
		exitCode: (code: number) => `code de sortie ${code}`,
		timedOut: "délai dépassé",
		cardAborted: "interrompu",
		terminal: "Terminal",
		changes: "Modifications",
		content: "Contenu",
		error: "Erreur",
		copy: "Copier",
		openLine: (line: number) => `Ouvrir la ligne ${formatNumber(line)}`,
		showAllLines: (count: number) => (count <= 1 ? "Tout afficher" : `Afficher les ${formatNumber(count)} lignes`),
		showFirstLines: (count: number) =>
			count <= 1 ? "Afficher la première ligne" : `Afficher les ${formatNumber(count)} premières lignes`,
		showLastLines: (count: number) =>
			count <= 1 ? "Afficher la dernière ligne" : `Afficher les ${formatNumber(count)} dernières lignes`,
		fullOutput: (path: string) => `La sortie complète se trouve dans ${path}`,
		noSuchFile: (path: string) => `Fichier introuvable : ${path}`,
		noPermission: (path: string) => `Permission refusée : ${path}`,
		isFolder: (path: string) => `Un dossier, pas un fichier : ${path}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
