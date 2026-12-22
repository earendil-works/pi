// French catalog for pi.commands.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/commands";

const RESULT_FORMATS = {
	time: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
	date: { month: "short", day: "numeric" },
	year: { month: "short", day: "numeric", year: "numeric" },
} as const;

/** A list of commands, as this language joins it: one formatter, made once. */
const LIST = new Intl.ListFormat("fr", { type: "conjunction" });

export const catalog = {
	namespace: "pi.commands",
	locale: "fr",
	messages: {
		open: "Menu des commandes",
		logKeys: "Journaliser les touches pressées",
		search: "Rechercher des commandes et des emplacements",
		searchPi: "Rechercher dans Pi",
		searchShort: "Rechercher dans Pi…",
		searchRoot: "Rechercher des commandes, des sessions et des documents…",
		placeholder: "Rechercher…",
		close: "Fermer",
		commands: "Commandes",
		resultTime: (at: number, format: keyof typeof RESULT_FORMATS) => formatTime(at, RESULT_FORMATS[format]),
		nothingFound: "Aucun résultat",
		searching: "Recherche…",
		more: (title: string) => `Plus de résultats pour ${title}`,
		changeKeys: "Modifier les raccourcis…",
		removeChip: (label: string) => `Quitter ${label}`,
		failed: (title: string, why: string) => `« ${title} » n’a pas fonctionné : ${why}`,
		editorTitle: "Raccourcis clavier",
		editorSummary: (count: number) =>
			count <= 1
				? `${formatNumber(count)} commande modifiée par vous`
				: `${formatNumber(count)} commandes modifiées par vous`,
		editorSkipped: (count: number) =>
			count <= 1 ? `${formatNumber(count)} modification ignorée` : `${formatNumber(count)} modifications ignorées`,
		editorSearch: "Rechercher des commandes",
		editorByKeys: "Rechercher en appuyant sur des touches",
		editorPressKeys: "Appuyez sur des touches…",
		editorNoKey: "Aucun raccourci",
		editorFromPi: "De ce Pi",
		editorFromPolicy: "De la stratégie de l’appareil",
		editorYours: "Personnalisé",
		editorRemoveKey: (key: string) => `Retirer ${key}`,
		editorAlso: (titles: readonly string[]) => `Également utilisé par : ${LIST.format(titles)}`,
		editorRemoved: (key: string) => `Retiré : ${key}`,
		editorRestore: "Restaurer",
		editorRestoreKey: (key: string) => `Restaurer ${key}`,
		editorReset: "Réinitialiser",
		editorResetCommand: (command: string) => `Réinitialiser les raccourcis de ${command}`,
		editorAdd: "Ajouter un raccourci",
		editorNewKey: "Nouveau raccourci",
		editorRecordHint: "Appuyez sur les touches, ou tapez leurs noms (mod+k s, escape). Appuyer sur Escape annule.",
		editorNotAKey: (reason: string) => `Raccourci non valide : ${reason}`,
		editorAddShort: "Ajouter",
		editorCancel: "Annuler",
		editorSave: "Enregistrer",
		editorPiProblem: (reason: string) => `Le keybindings.json de ce Pi est ignoré : ${reason}`,
		editorPolicyProblem: (reason: string) =>
			`Le keybindings.json de la stratégie de l’appareil est ignoré : ${reason}`,
		editorYourProblem: (reason: string) => `Votre modification est ignorée : ${reason}`,
		editorFileHeld: (path: string, problems: string) =>
			`Impossible de lire ${path} : ${problems}. Ses derniers raccourcis valides restent en vigueur.`,
		editorFileUnread: (path: string, problems: string) => `Impossible de lire ${path} : ${problems}.`,
		editorFileKept: (path: string) =>
			`${path} contient une modification inutilisable ; ses derniers raccourcis valides restent en vigueur.`,
		editorPiSkipped: (path: string, command: string, reason: string) =>
			`Les raccourcis de « ${command} » dans ${path} sont ignorés : ${reason}`,
		editorUnknown: "Aucun plugin ne fournit cette commande",
		editorUnknownGroup: "Non fournies par un plugin",
		editorOnly: (title: string) => `Affichage de ${title}`,
		editorShowAll: "Afficher toutes les commandes",
		editorNoMatch: "Aucune commande ne correspond.",
		editorTools: "Importer, exporter, modifier en JSON",
		editorEditJson: "Modifier en JSON",
		editorExport: "Exporter",
		editorImport: "Importer",
		editorCopy: "Copier en JSON",
		editorUnreadable: (reason: string) => `Ce n’est pas une liste de raccourcis : ${reason}`,
		editorImportTitle: "Importer des raccourcis clavier",
		editorImportNothing: "Cette importation ne change rien.",
		editorReplace: "Remplacer",
		editorBackToDefaults: "revient aux valeurs par défaut",
		editorAdds: (keys: string) => `ajoute ${keys}`,
		editorRemoves: (keys: string) => `retire ${keys}`,
		editorWithArgs: (value: string) => `→ ${value}`,
		editorArgs: "Valeur",
		editorArgsNone: "Aucune (la commande la demande)",
		editorArgsJson: "La valeur JSON que le raccourci transmet à la commande.",
		editorArgsJsonOptional: "La valeur JSON que le raccourci transmet à la commande. Laissez vide pour aucune.",
		editorArgsNeeded: "Cette commande a besoin d’une valeur",
		editorArgsRefused: (reason: string) => `La commande n’accepte pas cette valeur : ${reason}`,
		editorShowAllKeys: (count: number) => `Afficher les ${formatNumber(count)} raccourcis`,
		editorShowFewerKeys: "Afficher moins de raccourcis",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
