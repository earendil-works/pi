// French catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const LIST = new Intl.ListFormat("fr", { type: "conjunction" });
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 4 };

/** A span of milliseconds the way the trace shows it: 840 ms, 2,4 s, 3 min 12 s. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))} ms`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)} s`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)} min ${formatNumber(Math.round((ms % 60_000) / 1000))} s`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "fr",
	messages: {
		title: "Infos de session",
		loading: "Chargement…",
		refresh: "Actualiser",
		noAccess:
			"Les infos de session nécessitent le rôle Éditeur sur cette session : elles affichent le prompt des agents et tous les stockages de la session.",
		conversation: "Conversation",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "Principale",
		copy: "Copier",
		copied: "Copié",
		none: "Aucun",
		yes: "Oui",
		no: "Non",
		tabOverview: "Vue d’ensemble",
		tabTrace: "Trace",
		tabPrompt: "Prompt",
		tabContext: "Contexte",
		tabTasks: "Tâches",
		tabData: "Données",
		tabs: "Sections des infos de session",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `~${formatNumber(n, COMPACT)} tokens`,
		chars: (n: number) => (n <= 1 ? `${formatNumber(n)} caractère` : `${formatNumber(n)} caractères`),
		entry: (n: number) => `Entrée ${formatNumber(n)}`,

		// Overview
		session: "Session",
		sessionId: "ID de session",
		mainConversation: "Conversation principale",
		model: "Modèle",
		modelProvider: "Fournisseur de modèles",
		thinking: "Réflexion",
		location: "Lieu de travail",
		conversations: "Conversations",
		runState: "Exécution",
		lastActivity: "Dernière activité",
		workerProcess: "Processus worker",
		pid: "ID de processus",
		runtime: "Environnement d’exécution",
		uptime: "Actif depuis",
		memory: "Mémoire (RSS)",
		heap: "Tas JavaScript",
		heapOf: (used: number, total: number) => `${formatBytes(used)} sur ${formatBytes(total)}`,
		storage: "Stockage",
		folder: "Dossier",
		storageNote:
			"Le dossier privé du worker : son stockage contient les conversations, entrées, documents et tâches de Durable.",
		durable: "Durable",
		scheduling: "Planification",
		workToRun: "Travail à exécuter",
		nextWake: "Prochain réveil",
		liveTasks: "Tâches actives",
		submissions: "Saisies en file d’attente et placées",
		usage: "Utilisation",
		usageNote: "Les appels de modèle de toutes les conversations, y compris ceux qui ont échoué ou ont été annulés.",
		input: "Entrée",
		output: "Sortie",
		cacheRead: "Lecture du cache",
		cacheWrite: "Écriture du cache",
		cost: "Coût",
		runSettings: "Paramètres d’exécution",

		// Trace
		runs: "Exécutions",
		modelCalls: "Appels de modèle",
		toolCalls: "Appels d’outils",
		errors: "Erreurs",
		cacheHit: "Succès de cache",
		contextPerRequest: "Contexte par requête",
		contextPerRequestNote:
			"Tokens d’entrée de chaque appel de modèle ; la partie la plus foncée a été lue dans le cache du fournisseur.",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)} tokens, dont ${formatNumber(cached, COMPACT)} issus du cache`,
		earlierRun: "Commencée avant les entrées chargées",
		loadEarlier: "Charger les entrées précédentes",
		noEntries: "Rien ici pour l’instant.",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `mise à jour de ${LIST.format(set)}` : undefined,
				removed.length > 0 ? `suppression de ${LIST.format(removed)}` : undefined,
				toolsAdded > 0
					? `${formatNumber(toolsAdded)} ${toolsAdded <= 1 ? "outil ajouté" : "outils ajoutés"}`
					: undefined,
				toolsRemoved > 0
					? `${formatNumber(toolsRemoved)} ${toolsRemoved <= 1 ? "outil retiré" : "outils retirés"}`
					: undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "Prompt modifié" : `Prompt modifié : ${parts.join(" ; ")}`;
		},
		compacted: "Contexte compacté",
		reset: "Contexte réinitialisé",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "Appels effectués par le script : leurs durées, disposées les unes après les autres.",
		started: "Début",
		took: "Durée",
		stopReason: "Motif d’arrêt",
		respondedAs: "Réponse en tant que",
		api: "API",
		reasoning: "Raisonnement",
		text: "Texte",
		thinkingChars: "Réflexion",
		calls: "Appels",
		call: "Appel",
		outcome: "Résultat",
		ok: "OK",
		failed: "Échec",
		unfinished: "Inachevé",
		arguments: "Arguments",
		role: "Rôle",
		called: "Appelé",
		noResultYet: "En attente",
		noResultYetNote: "Pas encore de résultat : toujours en cours, ou l’exécution s’est arrêtée avant la réponse",
		images: "Images",
		error: "Erreur",
		showEntry: "Afficher l’entrée",
		hideEntry: "Masquer l’entrée",
		task: "Tâche",

		// Prompt
		promptInEffect: "Prompt système en vigueur",
		promptNote:
			"Reconstitué à partir des entrées pi.system du contexte : exactement ce qui a été envoyé au modèle, dans le même ordre.",
		sectionCount: (n: number) => (n <= 1 ? `${formatNumber(n)} section` : `${formatNumber(n)} sections`),
		copyPrompt: "Copier le prompt",
		toolsInEffect: "Outils en vigueur",
		toolCount: (n: number) => (n <= 1 ? `${formatNumber(n)} outil` : `${formatNumber(n)} outils`),
		renderedNothing: "Sections rendues par l’agent qui n’affichent rien pour le moment",
		agent: "Agent",
		workingFolder: "Dossier de travail",
		turnLimit: "Limite de tours",
		instructions: "Instructions",
		compaction: "Compactage",
		extensions: "Extensions",
		offered: "Proposés au modèle",
		callable: "Appelables depuis les scripts",
		hooks: "Hooks",
		systemEntries: "Entrées système",

		// Context
		nextRequest: "Contexte de la prochaine requête",
		contextNote:
			"Tailles estimées à partir des caractères (environ 4 par token) ; les tokens de la dernière requête sont ceux du fournisseur.",
		startsAt: "Commence à",
		start: "Début de la conversation",
		lastRequest: "Dernière requête",
		messages: "Messages",
		roleSystem: "Système",
		roleUser: "Utilisateur",
		roleAssistant: "Assistant",
		roleToolResult: "Résultats d’outils",
		tool: "Outil",
		size: "Taille",

		// Tasks
		tasksNote:
			"Les tâches actives de Durable, au fil de leurs changements : la génération de chaque exécution, ses appels d’outils, ses compactages, ses sous-agents.",
		noTasks: "Aucune tâche active : rien ne s’exécute ni n’attend.",
		state: "État",
		background: "en arrière-plan",
		aborting: "annulation en cours",
		scheduler: "Planificateur",
		blocked: (reason: string) => `Bloquée : ${reason}`,
		waitingOn: (tasks: readonly string[]) => `En attente de ${LIST.format(tasks)}`,
		sleepingUntil: (at: number) => `En veille jusqu’à ${formatTime(at, CLOCK)}`,

		// Data
		documents: "Documents",
		record: "Enregistrement de la conversation",
		agentThing: "Élément agent (les lignes du serveur)",
		entries: "Entrées",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
