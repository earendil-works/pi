// German catalog for pi.harness.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/harness";

export const catalog = {
	namespace: "pi.harness",
	locale: "de",
	messages: {
		workEnded: "Die Arbeit dieser Sitzung ist beendet: Sie wurde archiviert oder entfernt.",
		agentTools: "Agentenwerkzeuge",
		tickSwitchesRead: "Ansehen, welche Werkzeuge aktiv sind",
		tickSwitchesUse: "Die aktiven Werkzeuge verwenden",
		tickSwitchesEdit: "Werkzeuge ein- und ausschalten",
		switchesSelection: "Werkzeugauswahl",
		switchesManage: "Agenten wählen ihre Werkzeuge selbst",
		switchesManageLine:
			"Wo eine Person sie zum Admin gemacht hat, können Agenten diese Werkzeuge ein- und ausschalten, auch die hier ausgeschalteten.",
		placesTitle: "Orte und Dinge",
		placesNote:
			"Agenten können Orte und Dinge finden, umbenennen, verschieben, archivieren oder löschen. Sie können Personen in der Sitzung Dinge zeigen, Fragen stellen oder eine Rolle anfragen. Wo sie Admin sind, können sie geerbte Dinge deaktivieren, Rollen vergeben und Einladungslinks und Gruppen erstellen.",
		placesAccess: "Rollen und Privatsphäre",
		placesLinks: "Einladungslinks",
		placesMembership: "Gruppen",
		placesHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Werkzeuge für Orte und Dinge.",
		placesFind: "Finden und zeigen",
		placesOrganize: "Organisieren",
		placesQuestions: "Fragen und Anfragen",
		placesThings: "Dinge auflisten",
		placesWorkspaces: "Orte auflisten",
		placesOpen: "Personen Dinge zeigen",
		placesOpenLine: "Sie öffnen sich neben der Unterhaltung.",
		placesRename: "Umbenennen",
		placesRenameLine: "Die Sitzung, einen Ort oder ein Ding.",
		placesRemove: "Orte und Dinge löschen",
		placesRemoveLine: "Gelöschte Orte und Dinge lassen sich nicht wiederherstellen.",
		placesArchive: "Orte archivieren",
		placesRestore: "Archivierte Orte wiederherstellen",
		placesArchived: "Archivierte Orte auflisten",
		placesMove: "Orte und Dinge verschieben",
		placesPreviewMove: "Eine Verschiebung prüfen",
		placesPreviewMoveLine: "Zeigt die Auswirkungen, ohne etwas zu verschieben.",
		placesHide: "Geerbte Dinge deaktivieren",
		placesHideLine: "Nur wo sie Admin sind.",
		placesShowThings: "„Dinge erben“ ein- oder ausschalten",
		placesShowThingsLine: "Nur wo sie Admin sind.",
		placesRoles: "Ansehen, wer eine Rolle hat",
		placesCandidates: "Finden, wem man eine Rolle geben kann",
		placesSetRole: "Rollen vergeben",
		placesSetRoleLine:
			"Nur wo sie Admin sind. Bekommen die Agenten einer anderen Sitzung anderswo eine Rolle, wird diese Sitzung privat.",
		placesSetRoleExtra: "Plugin-Rollen vergeben",
		placesUnsetRole: "Rollen auf geerbt zurücksetzen",
		placesSetPrivate: "Orte privat machen",
		placesPreviewPrivate: "Privat prüfen",
		placesPreviewPrivateLine: "Ändert nichts.",
		placesInvite: "Einladungslinks erstellen",
		placesInviteLine: "Wer einen öffnet, bekommt die Rolle, die der Link vergibt.",
		placesPreviewInvite: "Eine Einladung prüfen",
		placesPreviewInviteLine: "Ändert nichts.",
		placesInvites: "Einladungslinks auflisten",
		placesInviteLink: "Einen Einladungslink erneut anzeigen",
		placesRevokeInvite: "Einladungslinks widerrufen",
		placesGroups: "Gruppen auflisten",
		placesGroup: "Die Mitglieder einer Gruppe ansehen",
		placesMakeGroup: "Gruppen erstellen",
		placesRenameGroup: "Gruppen umbenennen",
		placesRemoveGroup: "Gruppen löschen",
		placesRemoveGroupLine: "Endgültig: Die Rollen der Gruppe entfallen, ihre Mitglieder bleiben.",
		placesAddMember: "Gruppenmitglieder hinzufügen",
		placesRemoveMember: "Gruppenmitglieder entfernen",
		placesAsk: "Personen Fragen stellen",
		placesAskElevation: "Admin-Rolle anfragen",
		placesAskElevationLine: "Es ändert sich erst etwas, wenn ein Admin bestätigt, und nur so lange, wie er festlegt.",
		placesDropElevation: "Admin-Rolle abgeben",
		placesRequest: "Personen bitten, ein Ding zu erstellen",
		placesRequestSchema: "Anfragefelder prüfen",
		placesRequests: "Anfragen auflisten",
		placesWithdraw: "Anfragen zurückziehen",
		codemodeTitle: "Code-Modus",
		codemodeHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keinen Code-Modus.",
		tickCodemodeRead: "Ansehen, ob der Code-Modus aktiv ist",
		tickCodemodeUse: "Den Code-Modus verwenden, wenn er aktiv ist",
		tickCodemodeEdit: "Den Code-Modus ein- und ausschalten und sein Ausgabelimit ändern",
		codemodeNote:
			"Agenten schreiben Skripte, um mehrere Werkzeuge in einem Schritt zu nutzen und nur die nötigen Ergebnisse zurückzugeben.",
		codemodeSwitch: "Werkzeuge in Skripten nutzen",
		codemodeSwitchLine:
			"Die meisten Werkzeuge brauchen den Code-Modus. Ohne ihn bleiben nur direkt aufrufbare Werkzeuge.",
		codemodeBudget: "Standardlimit für die Ausgabe",
		codemodeBudgetLine: "Agenten können für jedes Skript ein anderes Limit anfordern.",
		tokens: (count: number) => `${formatNumber(count)} Token`,
		cardArchivedPlace: "Einen Ort archiviert",
		cardArchivedTimes: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Einen" : "einen"} archiviert` : `${formatNumber(count)} archiviert`,
		cardArchiving: "Wird archiviert",
		cardMovedPlace: "Einen Ort verschoben",
		cardMovedThing: "Ein Ding verschoben",
		cardMovedTimes: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Eines" : "eines"} verschoben` : `${formatNumber(count)} verschoben`,
		cardMoving: "Wird verschoben",
		cardRemovedPlace: "Einen Ort gelöscht",
		cardRemovedThing: "Ein Ding gelöscht",
		cardRemovedTimes: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Eines" : "eines"} gelöscht` : `${formatNumber(count)} gelöscht`,
		cardRemoving: "Wird gelöscht",
		cardRenamed: (name: string) => `Umbenannt in „${name}“`,
		cardRenamedNameless: "Umbenannt",
		cardRenamedTimes: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Einmal" : "einmal"} umbenannt` : `${formatNumber(count)}-mal umbenannt`,
		cardRenaming: (name: string) => `Wird umbenannt in „${name}“`,
		cardRenamingNameless: "Wird umbenannt",
		cardRestoredPlace: "Einen Ort wiederhergestellt",
		cardRestoredTimes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Einen" : "einen"} wiederhergestellt`
				: `${formatNumber(count)} wiederhergestellt`,
		cardRestoring: "Wird wiederhergestellt",
		cardShowed: "Ein Ding angezeigt",
		itemShown: "Angezeigt",
		cardShowedSomething: "Etwas angezeigt",
		cardShowedThings: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Ein" : "ein"} Ding angezeigt` : `${formatNumber(count)} Dinge angezeigt`,
		cardShowing: "Ein Ding wird angezeigt",
		cardSetRole: "Eine Rolle vergeben",
		cardRemovedRole: "Eine Rolle hier entfernt",
		cardUnsetRole: "Eine Rolle auf geerbt zurückgesetzt",
		cardSettingRole: "Eine Rolle wird geändert",
		cardSetRoles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Eine" : "eine"} Rolle geändert`
				: `${formatNumber(count)} Rollen geändert`,
		cardGavePluginRole: (role: string) => `Die Plugin-Rolle ${role} vergeben`,
		cardGaveAPluginRole: "Eine Plugin-Rolle vergeben",
		cardTookPluginRole: (role: string) => `Die Plugin-Rolle ${role} entzogen`,
		cardTookAPluginRole: "Eine Plugin-Rolle entzogen",
		cardMadePrivate: "Einen Ort privat gemacht",
		cardOpenedPlace: "Privat für einen Ort aufgehoben",
		cardChangingPrivate: "Privat wird geändert",
		cardChangedPrivate: (count: number) =>
			count === 1 ? "Privat geändert" : `Privat ${formatNumber(count)}-mal geändert`,
		cardMadeInvite: "Einen Einladungslink erstellt",
		cardMadeNamedInvite: (name: string) => `Den Einladungslink „${name}“ erstellt`,
		cardMakingInvite: "Ein Einladungslink wird erstellt",
		cardMadeInvites: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Einen" : "einen"} Einladungslink erstellt`
				: `${formatNumber(count)} Einladungslinks erstellt`,
		cardRevokedInvite: "Einen Einladungslink widerrufen",
		cardRevokingInvite: "Ein Einladungslink wird widerrufen",
		cardRevokedInvites: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Einen" : "einen"} Einladungslink widerrufen`
				: `${formatNumber(count)} Einladungslinks widerrufen`,
		cardMadeGroup: (name: string) => `Die Gruppe „${name}“ erstellt`,
		cardMadeAGroup: "Eine Gruppe erstellt",
		cardMakingGroup: "Eine Gruppe wird erstellt",
		cardRenamedGroup: (name: string) => `Eine Gruppe in „${name}“ umbenannt`,
		cardRenamedAGroup: "Eine Gruppe umbenannt",
		cardRemovedGroup: "Eine Gruppe gelöscht",
		cardAddedMember: "Einer Gruppe ein Mitglied hinzugefügt",
		cardRemovedMember: "Ein Mitglied aus einer Gruppe entfernt",
		cardChangingGroup: "Eine Gruppe wird geändert",
		cardChangedGroups: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Eine" : "eine"} Gruppe geändert`
				: `Gruppen ${formatNumber(count)}-mal geändert`,
		cardHidHere: "Ein geerbtes Ding hier deaktiviert",
		cardShowedHere: "Ein geerbtes Ding hier aktiviert",
		cardQuietPlace: "„Dinge erben“ ausgeschaltet",
		cardShowsThings: "„Dinge erben“ eingeschaltet",
		cardHiding: "Geerbtes wird geändert",
		cardHidTimes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Geändert" : "geändert"}, was geerbt wird`
				: `${formatNumber(count)}-mal geändert, was geerbt wird`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
