// French catalog for pi.transcript.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/transcript";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const TOKENS: Intl.NumberFormatOptions = {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 0 };
const KILODOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumFractionDigits: 1,
};
const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const FRACTION: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumSignificantDigits: 2 };
const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
const LIST = new Intl.ListFormat("fr", { type: "conjunction" });

/** An amount as exact as it is worth reading: "12,40 $US", "0,031 $US", "0,00 $US". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[.!?]$/.test(why) ? why : `${why}.`;
}

export const catalog = {
	namespace: "pi.transcript",
	locale: "fr",
	messages: {
		sessionView: "Conversation",
		denied: "Vous ne pouvez pas lire cette conversation.",
		missing: "Cette conversation est introuvable ici.",
		messageUnavailable: "Ce message n’est pas disponible.",
		composerUnavailable: "Vous ne pouvez pas écrire dans cette conversation ici.",
		loading: "Chargement…",
		loadingConversation: "Chargement de la conversation…",
		earlier: "Messages précédents",
		loadingEarlier: "Chargement des messages précédents…",
		start: "Début de la conversation",
		gap: "Charger plus",
		conversationFailed: "Impossible de charger la conversation.",
		revealFailed: "Impossible de charger ce message.",
		findingMessage: "Recherche du message…",
		earlierFailed: "Impossible de charger les messages précédents.",
		gapFailed: "Impossible de charger ces messages.",
		toEnd: "Défiler jusqu’à la fin",
		copyAnswer: "Copier la réponse",
		copied: "Copié",
		thought: "Réflexion",
		note: "Note",
		compacted: "Contexte compacté",
		handoff: "Contexte transmis",
		viewSummaryLabel: "Contexte compacté, voir le résumé",
		viewNoteLabel: "Contexte transmis, voir la note",
		compactionSummary: "Résumé du compactage",
		handoffNote: "Note de passation",
		summaryTab: (entry: number) => `Résumé #${entry}`,
		handoffTab: (entry: number) => `Passation #${entry}`,
		reset: "Nouveau contexte",
		compacting: "Compactage du contexte…",
		cancelCompaction: "Annuler",
		cancelCompactionLabel: "Annuler le compactage",
		stopped: "Arrêté",
		answerFailed: "La réponse a échoué",
		runFailed: "L’exécution s’est terminée sans réponse",
		pickModel: "Choisir un modèle",
		used: (tool: string, count: number, place: "first" | "later") =>
			`${place === "first" ? "Outil" : "outil"} ${tool} utilisé${count <= 1 ? "" : ` ${formatNumber(count)} fois`}`,
		failures: (count: number) => (count <= 1 ? `${formatNumber(count)} échec` : `${formatNumber(count)} échecs`),
		working: "Travail en cours…",
		thinking: "Réflexion…",
		steps: (count: number) => (count <= 1 ? `${formatNumber(count)} étape` : `${formatNumber(count)} étapes`),
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)} ms`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1).replace(".", ",")} s`
					: ms < 60_000
						? `${Math.floor(ms / 1000)} s`
						: `${Math.floor(ms / 60_000)} min ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")} s`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`,
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `Exécution de ${tool}`,
		statusParked: "En attente",
		statusError: "Échec",
		statusInterrupted: "Interrompu",
		statusCancelled: "Annulé",
		ranScript: "Script exécuté",
		runningScript: "Exécution d’un script",
		questionAsked: "Question posée par l’agent",
		questionAsking: "Pose d’une question",
		elevationAsked: "Droits d’administrateur demandés par l’agent",
		elevationAsking: "Demande des droits d’administrateur",
		elevationDropped: "Droits d’administrateur rendus par l’agent",
		elevationDropping: "Abandon des droits d’administrateur",
		elevationEndedPlain: "Les droits d’administrateur de l’agent ont pris fin",
		elevationExpired: (place: string) =>
			`Les droits d’administrateur de l’agent dans ${place} ont pris fin : le délai a expiré`,
		elevationTakenBack: (place: string) => `Les droits d’administrateur de l’agent dans ${place} ont été retirés`,
		elevationTakenBackBy: (place: string, by: string) =>
			`${by} a retiré les droits d’administrateur de l’agent dans ${place}`,
		elevationRemoved: (place: string) =>
			`Les droits d’administrateur de l’agent dans ${place} ont pris fin : l’emplacement a été supprimé`,
		thingRequested: "Élément demandé par l’agent",
		thingRequesting: "Demande d’un élément",
		questionReply: "Réponse à une question",
		questionResolved: "Question résolue",
		questionDeclined: "Question refusée",
		questionExpired: "Question expirée",
		questionClosed: "Question fermée",
		requestReply: "Mise à jour de la demande",
		requestStatusResolved: "Demande résolue",
		requestStatusDeclined: "Refusée",
		requestStatusExpired: "Expirée",
		requestStatusClosed: "Fermée",
		answerYes: "Oui",
		answerNo: "Non",
		answerAllow: "Autoriser",
		settledAnswered: "Répondue",
		settledApproved: "Approuvée",
		ranScripts: (count: number, place: "first" | "later") =>
			count <= 1 ? `${place === "first" ? "Script" : "script"} exécuté` : `${formatNumber(count)} scripts exécutés`,
		scriptCalls: (count: number, failed: number) =>
			`${count <= 1 ? `${formatNumber(count)} appel` : `${formatNumber(count)} appels`}${
				failed === 0 ? "" : failed === 1 ? ", 1 échec" : `, ${formatNumber(failed)} échecs`
			}`,
		script: "Script",
		output: "Sortie",
		stepsTitle: "Étapes",
		stepsEmpty: "Sélectionnez une exécution de l’agent dans la transcription pour en voir les étapes.",
		runFurther: "Cette exécution se trouve plus haut dans la conversation.",
		loadEarlier: "Charger les messages précédents",
		runGone: "Cette exécution n’est pas dans cette conversation.",
		input: "Entrée",
		error: "Erreur",
		images: (count: number) => (count <= 1 ? "Image" : "Images"),
		noOutput: "Aucune sortie.",
		outputNotKept: "La sortie de cet appel n’est pas conservée une fois qu’il est terminé.",
		runningNow: "En cours…",
		copy: "Copier",
		detailGroup: "Transcription",
		detail: "Niveau de détail",
		detailHint: "Ce que la transcription affiche de chaque tour",
		detailLevel: (level: number): string =>
			level === 1
				? "Réponses seulement"
				: level === 2
					? "Standard"
					: level === 3
						? "Avec la réflexion"
						: "Toutes les étapes",
		message: "Message",
		placeholder: "Écrire à Pi…",
		placeholderTo: (name: string) => `Écrire à ${name}…`,
		placeholderChat: "Écrire aux personnes présentes… @Pi pour demander à Pi",
		chatMode: "Mode chat",
		chatModeOn: "Mode chat activé : les messages vont aux personnes présentes. Mentionnez @Pi pour demander à Pi.",
		chatModeOff: "Mode chat désactivé : les messages vont à Pi.",
		chatMessage: "Chat",
		noModelChosen: "Aucun modèle choisi",
		chooseModel: "Choisir un modèle",
		restoresSubagent: "L’envoi restaure ce sous-agent",
		send: "Envoyer",
		steer: "Orienter",
		queue: "Mettre en file d’attente",
		sendToPi: "Envoyer à Pi",
		sendToPeople: "Envoyer aux personnes",
		stop: "Arrêter",
		sendCommand: "Envoyer le message",
		queueCommand: "Mettre le message en file d’attente",
		sendOtherCommand: "Envoyer à Pi en mode chat, sinon aux personnes",
		chatModeCommand: "Activer ou désactiver le mode chat",
		stopCommand: "Arrêter l’agent",
		stopRun: "Arrêter l’exécution",
		detailCommand: "Niveau de détail…",
		compactCommand: "Compacter le contexte…",
		compactTitle: "Instructions personnalisées pour le résumé (facultatif)",
		compactNow: "Compacter maintenant",
		compactWith: (instructions: string) => `Compacter avec : ${instructions}`,
		commandsTitle: "Commandes",
		compactHint: "[instructions] · Compacter manuellement le contexte de la session",
		close: "Fermer",
		draftNotSaved:
			"Ce brouillon ne peut pas être enregistré sur cet appareil : le stockage du navigateur est plein ou désactivé.",
		suggestions: "Suggestions",
		nothingFound: "Aucun résultat",
		searching: "Recherche…",
		goInto: "Ouvrir ce dossier",
		more: "Plus",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what} : ${warning}`,
		mentionOpensAfter: (what: string) => `, ${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `, ${what} : ${warning}`,
		unavailable: "Pi ne peut pas lire ceci",
		notRead: "Pi n’a pas pu lire ceci",
		pasted: "Collé",
		pastedText: "texte collé",
		lines: (count: number) => (count <= 1 ? `${formatNumber(count)} ligne` : `${formatNumber(count)} lignes`),
		quoted: "Réponse citée :",
		quotedShort: "Citation :",
		quotedResponse: "réponse citée",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, sélectionné. Appuyez sur ${key} pour le retirer`,
		chipRemoved: (name: string) => `${name} retiré`,
		quote: "Citer",
		upload: "Import",
		uploadedFile: "fichier",
		attach: "Joindre des fichiers",
		uploading: (name: string) => `Import de ${name}`,
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "Sera importé à l’envoi",
		sendingOnce: (files: number) =>
			files <= 1
				? "Envoi dès que le fichier sera importé"
				: `Envoi dès que les ${formatNumber(files)} fichiers seront importés`,
		attachNothing: "Rien ici n’accepte de fichiers.",
		handedUploading: "Import des fichiers…",
		handedSending: "Envoi…",
		handedNotSent: "La session a été créée, mais ce message n’a pas pu lui être envoyé.",
		didntUpload: (name: string, why: string) => `${name} n’a pas été importé. ${sentence(why)}`,
		uploadsFailed: (sentences: readonly string[]) => sentences.join(" "),
		retry: "Réessayer",
		uploadGone: (name: string) =>
			`${name} n’a pas été importé : l’endroit où il était importé n’est plus disponible ici. Joignez-le à nouveau.`,
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `Non envoyé : l’import de ${names[0]} a commencé avant une mise à jour. Envoyez une fois le fichier arrivé, ou retirez-le.`
				: `Non envoyé : l’import de ${LIST.format(names)} a commencé avant une mise à jour. Envoyez une fois les fichiers arrivés, ou retirez-les.`,
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `Non envoyé : ${names[0]} a été joint avant une mise à jour. Joignez-le à nouveau, ou retirez-le.`
				: `Non envoyé : ${LIST.format(names)} ont été joints avant une mise à jour. Joignez-les à nouveau, ou retirez-les.`,
		leftOut: (names: readonly string[], limit: string) =>
			`${names.length === 1 ? "1 fichier n’a pas été joint" : `${formatNumber(names.length)} fichiers n’ont pas été joints`} : ${LIST.format(names.map((name) => `${name} dépasse ${limit}`))}.`,
		dropFiles: "Déposez des fichiers pour les joindre",
		dropMentions: "Déposez pour mentionner",
		modelRefused: (name: string, reason: string) => `${name} n’a pas été choisi : ${reason}`,
		levelRefused: (level: string, reason: string) =>
			`Le niveau de réflexion ${level} n’a pas été appliqué : ${reason}`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Hier à ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} à ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)} à ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)} à ${formatTime(at, CLOCK)}`,
		you: "Vous",
		messageRole: "message",
		someone: "Quelqu’un",
		anAgent: "Agent",
		subagentFailed: (name: string) => `${name} · en échec`,
		openSubagent: (name: string) => `Ouvrir ${name}`,
		subagentStopped: (name: string) => `${name} · arrêté`,
		showMore: "Afficher plus",
		showLess: "Afficher moins",
		imageOf: (index: number, count: number) => `Image ${formatNumber(index)} sur ${formatNumber(count)}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		pictureFailed: "Impossible de charger l’image.",
		pictureCount: (index: number, count: number) => `${formatNumber(index)} sur ${formatNumber(count)}`,
		pictureActions: "Actions",
		pictureDownload: "Télécharger",
		pictureOpen: "Ouvrir dans un onglet",
		pathChoose: "Lequel ?",
		pathNotFound: (path: string, folder: string) => `Rien ne s’appelle ${path} dans ${folder} ni en dessous.`,
		pathNotThere: (path: string) => `${path} n’existe pas à cet endroit.`,
		pathPartial: "Le dossier est volumineux : la recherche n’a peut-être pas tout trouvé.",
		itemOpen: (name: string) => `Ouvrir ${name}`,
		itemNotAvailable: "Non disponible",
		pictureClose: "Fermer",
		picturePrevious: "Image précédente",
		pictureNext: "Image suivante",
		queuedSteer: "En file d’attente (orientation)",
		queuedFollowUp: "En file d’attente (suite)",
		editQueued: "Modifier",
		cancelQueued: "Annuler",
		queuedGone: "Ce message n’était plus en file d’attente.",
		contextSize: (size: number | null) => `/${size === null ? "–" : formatNumber(size, TOKENS)}`,
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `Contexte : ${formatNumber(used)} tokens`
				: `Contexte : ${formatNumber(used)} tokens utilisés sur ${formatNumber(size)}`,
		contextName: "Contexte",
		contextUnknownName: "Contexte : inconnu tant que les messages précédents ne sont pas chargés",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)} utilisés`,
		contextUsed: "Utilisé",
		contextFree: "Libre",
		contextOf: (size: number) => `sur ${formatNumber(size, TOKENS)}`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		cacheFigure: (rate: number | null) => `Cache ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null
				? "Taux de succès du cache : aucune requête pour l’instant"
				: `Taux de succès du cache : ${formatNumber(rate, PERCENT)}`,
		cacheName: "Taux de succès du cache",
		cacheTitle: "Taux de succès du cache (dernière requête)",
		cacheRead: "Lu dans le cache",
		cacheWritten: "Écrit dans le cache",
		cacheMissed: "Hors cache",
		cacheConversation: "Cette conversation",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => formatNumber(amount, KILODOLLARS),
		costFigureName: (amount: number) => `Coût de cette session : ${exactDollars(amount)}`,
		costName: "Coût",
		costTitle: "Coût de cette session",
		costAgentTitle: (name: string) => `Coût, ${name}`,
		costAgents: "Par agent",
		costSession: "Session",
		costMain: "Agent principal",
		costHere: "celui-ci",
		costInput: "Entrée",
		costOutput: "Sortie",
		costCacheRead: "Lectures du cache",
		costCacheWrite: "Écritures du cache",
		costLast: "Dernière réponse",
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
