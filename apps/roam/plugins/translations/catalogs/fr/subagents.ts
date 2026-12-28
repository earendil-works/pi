// French catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";

const COUNTS = new Intl.ListFormat("fr", { type: "unit" });

export const catalog = {
	namespace: "pi.subagents",
	locale: "fr",
	messages: {
		kindTitle: "Outils de sous-agents",
		hiddenLine:
			"Désactivé ici : les agents d’ici et en dessous ne démarrent aucun sous-agent (les messages déjà envoyés arrivent quand même).",
		tickRead: "Voir quelles options sont activées",
		tickUse: "Démarrer des sous-agents et leur écrire",
		tickEdit: "Activer et désactiver les options",
		toolsNote: "Les agents délèguent des parties d’une tâche à des sous-agents et reçoivent leurs rapports.",
		switchLabel: "Démarrer des sous-agents et leur écrire",
		listTitle: "Sous-agents",
		runningCount: (count: number) => `${formatNumber(count)} en cours`,
		failedCount: (count: number) => `${formatNumber(count)} en échec`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title} : ${COUNTS.format(counts)}`,
		filter: "Filtrer par nom",
		groupFailed: "En échec",
		failedOther: "Terminé sans réponse",
		groupRunning: "En cours",
		groupDone: "Terminés",
		archiveDone: "Tout archiver",
		archived: "Archivés",
		noArchived: "Aucun sous-agent archivé",
		forked: "Dérivé de la conversation principale",
		working: "En cours",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`
					: `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} min`,
		archiveOne: (name: string) => `Archiver ${name}`,
		tabTitle: "Sous-agent",
		restoreOne: (name: string) => `Restaurer ${name}`,
		unavailable: "Non disponible",
		openSubagent: "Ouvrir un sous-agent…",
		spawned: (name: string) => `Sous-agent ${name} démarré`,
		spawnedUnnamed: "Sous-agent démarré",
		spawning: (name: string) => `Démarrage du sous-agent ${name}`,
		spawningUnnamed: "Démarrage d’un sous-agent",
		itemStarted: "Démarré",
		calls: (count: number, place: "first" | "later") =>
			count <= 1
				? `${place === "first" ? "Sous-agent" : "sous-agent"} appelé`
				: `${place === "first" ? "Sous-agents" : "sous-agents"} appelés ${formatNumber(count)} fois`,
		messaged: (name: string) => `Message envoyé à ${name}`,
		messagedUnnamed: "Message envoyé à un sous-agent",
		readAnswer: (name: string) => `Réponse de ${name} lue`,
		readAnswerUnnamed: "Réponse d’un sous-agent lue",
		updated: (name: string) => `${name} mis à jour`,
		updatedUnnamed: "Sous-agent mis à jour",
		stoppedAgent: (name: string) => `${name} arrêté`,
		stoppedUnnamed: "Sous-agent arrêté",
		archivedAgent: (name: string) => `${name} archivé`,
		archivedUnnamed: "Sous-agent archivé",
		called: "Appel de sous-agent",
		listed: "Sous-agents listés",
		openAgent: (name: string) => `Ouvrir la transcription de ${name}`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("fr", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} en cours`,
		groupFinished: (names: string) => `${names} terminé`,
		startedWorking: (name: string) => `${name} a commencé à travailler`,
		finishedAgent: (name: string) => `${name} terminé`,
		failedAgent: (name: string) => `${name} a échoué`,
		agentStopped: (name: string) => `${name} arrêté`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
