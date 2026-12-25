// Spanish catalog for pi.harness.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/harness";

export const catalog = {
	namespace: "pi.harness",
	locale: "es",
	messages: {
		workEnded: "El trabajo de esta sesión terminó: se archivó o se eliminó.",
		agentTools: "Herramientas de los agentes",
		tickSwitchesRead: "Ver qué herramientas están activadas",
		tickSwitchesUse: "Usar las herramientas activadas",
		tickSwitchesEdit: "Activar y desactivar herramientas",
		switchesSelection: "Selección de herramientas",
		switchesManage: "Los agentes eligen sus propias herramientas",
		switchesManageLine:
			"Donde una persona les dio permisos de administrador, los agentes pueden activar o desactivar estas herramientas, incluidas las desactivadas aquí.",
		placesTitle: "Lugares y elementos",
		placesNote:
			"Los agentes pueden buscar, renombrar, mover, archivar o eliminar lugares y elementos. Pueden mostrar elementos a las personas de la sesión, hacer preguntas o solicitar un rol. Donde son administradores, pueden desactivar elementos heredados, dar roles y crear enlaces de invitación y grupos.",
		placesAccess: "Roles y privacidad",
		placesLinks: "Enlaces de invitación",
		placesMembership: "Grupos",
		placesHidden:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas para lugares y elementos.",
		placesFind: "Buscar y mostrar",
		placesOrganize: "Organizar",
		placesQuestions: "Preguntas y solicitudes",
		placesThings: "Listar elementos",
		placesWorkspaces: "Listar lugares",
		placesOpen: "Mostrar elementos a las personas",
		placesOpenLine: "Se abren junto a la conversación.",
		placesRename: "Renombrar",
		placesRenameLine:
			"La sesión, un lugar o un elemento. Las herramientas de sesiones también pueden renombrar una sesión.",
		placesRemove: "Eliminar lugares y elementos",
		placesRemoveLine: "Los lugares y elementos eliminados no se pueden restaurar.",
		placesArchive: "Archivar lugares",
		placesRestore: "Restaurar lugares archivados",
		placesArchived: "Listar lugares archivados",
		placesMove: "Mover lugares y elementos",
		placesPreviewMove: "Previsualizar un movimiento",
		placesPreviewMoveLine: "Muestra los efectos sin mover nada.",
		placesHide: "Desactivar elementos heredados",
		placesHideLine: "Solo donde son administradores.",
		placesShowThings: "Activar o desactivar «Heredar elementos»",
		placesShowThingsLine: "Solo donde son administradores.",
		placesRoles: "Ver quién tiene un rol",
		placesCandidates: "Buscar a quién dar un rol",
		placesSetRole: "Dar roles",
		placesSetRoleLine:
			"Solo donde son administradores. Dar un rol en otro lugar a los agentes de otra sesión hace que esa sesión sea Privada.",
		placesSetRoleExtra: "Dar roles de complemento",
		placesUnsetRole: "Volver a los roles heredados",
		placesSetPrivate: "Marcar lugares como Privados",
		placesSetPrivateLine: "Con una sesión, también pueden hacerlo las herramientas de sesiones.",
		placesPreviewPrivate: "Previsualizar Privado",
		placesPreviewPrivateLine: "No cambia nada.",
		placesInvite: "Crear enlaces de invitación",
		placesInviteLine: "Quien abra uno recibe el rol que otorga.",
		placesPreviewInvite: "Previsualizar una invitación",
		placesPreviewInviteLine: "No cambia nada.",
		placesInvites: "Listar enlaces de invitación",
		placesInviteLink: "Volver a mostrar un enlace de invitación",
		placesRevokeInvite: "Revocar enlaces de invitación",
		placesGroups: "Listar grupos",
		placesGroup: "Ver los miembros de un grupo",
		placesMakeGroup: "Crear grupos",
		placesRenameGroup: "Renombrar grupos",
		placesRemoveGroup: "Eliminar grupos",
		placesRemoveGroupLine: "Para siempre: sus roles desaparecen, sus miembros se quedan.",
		placesAddMember: "Añadir miembros a grupos",
		placesRemoveMember: "Quitar miembros de grupos",
		placesAsk: "Hacer preguntas a las personas",
		placesAskElevation: "Solicitar permisos de administrador",
		placesAskElevationLine: "Nada cambia hasta que un administrador lo apruebe, y solo durante el tiempo que elija.",
		placesDropElevation: "Renunciar a los permisos de administrador",
		placesRequest: "Pedir a las personas que creen un elemento",
		placesRequestSchema: "Comprobar los campos de una solicitud",
		placesRequests: "Listar solicitudes",
		placesWithdraw: "Retirar solicitudes",
		codemodeTitle: "Modo código",
		codemodeHidden: "Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben el modo código.",
		tickCodemodeRead: "Ver si el modo código está activado",
		tickCodemodeUse: "Usar el modo código cuando está activado",
		tickCodemodeEdit: "Activar o desactivar el modo código y cambiar su límite de salida",
		codemodeNote:
			"Los agentes escriben scripts para usar varias herramientas en un solo paso y devolver solo los resultados que necesitan.",
		codemodeSwitch: "Usar herramientas en scripts",
		codemodeSwitchLine:
			"La mayoría de las herramientas requieren el modo código. Desactívalo para quedarte solo con las herramientas que los agentes pueden llamar directamente.",
		codemodeBudget: "Límite de salida predeterminado",
		codemodeBudgetLine: "Los agentes pueden pedir un límite distinto para cada script.",
		tokens: (count: number) => `${formatNumber(count)} tokens`,
		cardArchivedPlace: "Lugar archivado",
		cardArchivedTimes: (count: number) =>
			count === 1 ? `${formatNumber(count)} archivado` : `${formatNumber(count)} archivados`,
		cardArchiving: "Archivando",
		cardMovedPlace: "Lugar movido",
		cardMovedThing: "Elemento movido",
		cardMovedTimes: (count: number) =>
			count === 1 ? `${formatNumber(count)} movido` : `${formatNumber(count)} movidos`,
		cardMoving: "Moviendo",
		cardRemovedPlace: "Lugar eliminado",
		cardRemovedThing: "Elemento eliminado",
		cardRemovedTimes: (count: number) =>
			count === 1 ? `${formatNumber(count)} eliminado` : `${formatNumber(count)} eliminados`,
		cardRemoving: "Eliminando",
		cardRenamed: (name: string) => `Renombrado como «${name}»`,
		cardRenamedNameless: "Renombrado",
		cardRenamedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Renombrado" : "renombrado"} ${count === 1 ? "una vez" : `${formatNumber(count)} veces`}`,
		cardRenaming: (name: string) => `Renombrando como «${name}»`,
		cardRenamingNameless: "Renombrando",
		cardRestoredPlace: "Lugar restaurado",
		cardRestoredTimes: (count: number) =>
			count === 1 ? `${formatNumber(count)} restaurado` : `${formatNumber(count)} restaurados`,
		cardRestoring: "Restaurando",
		cardShowed: "Elemento mostrado",
		itemShown: "Mostrado",
		cardShowedSomething: "Se mostró algo",
		cardShowedThings: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Elemento" : "elemento"} mostrado`
				: `${formatNumber(count)} elementos mostrados`,
		cardShowing: "Mostrando un elemento",
		cardSetRole: "Rol establecido",
		cardRemovedRole: "Rol quitado aquí",
		cardUnsetRole: "Rol restablecido al heredado",
		cardSettingRole: "Cambiando un rol",
		cardSetRoles: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Rol" : "rol"} cambiado` : `${formatNumber(count)} roles cambiados`,
		cardGavePluginRole: (role: string) => `Rol de complemento ${role} otorgado`,
		cardGaveAPluginRole: "Rol de complemento otorgado",
		cardTookPluginRole: (role: string) => `Rol de complemento ${role} retirado`,
		cardTookAPluginRole: "Rol de complemento retirado",
		cardMadePrivate: "Lugar marcado como Privado",
		cardOpenedPlace: "Lugar abierto",
		cardChangingPrivate: "Cambiando la opción Privado",
		cardChangedPrivate: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Opción" : "opción"} Privado cambiada${count === 1 ? "" : ` ${formatNumber(count)} veces`}`,
		cardMadeInvite: "Enlace de invitación creado",
		cardMadeNamedInvite: (name: string) => `Enlace de invitación «${name}» creado`,
		cardMakingInvite: "Creando un enlace de invitación",
		cardMadeInvites: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Enlace" : "enlace"} de invitación creado`
				: `${formatNumber(count)} enlaces de invitación creados`,
		cardRevokedInvite: "Enlace de invitación revocado",
		cardRevokingInvite: "Revocando un enlace de invitación",
		cardRevokedInvites: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Enlace" : "enlace"} de invitación revocado`
				: `${formatNumber(count)} enlaces de invitación revocados`,
		cardMadeGroup: (name: string) => `Grupo «${name}» creado`,
		cardMadeAGroup: "Grupo creado",
		cardMakingGroup: "Creando un grupo",
		cardRenamedGroup: (name: string) => `Grupo renombrado como «${name}»`,
		cardRenamedAGroup: "Grupo renombrado",
		cardRemovedGroup: "Grupo eliminado",
		cardAddedMember: "Miembro añadido a un grupo",
		cardRemovedMember: "Miembro quitado de un grupo",
		cardChangingGroup: "Cambiando un grupo",
		cardChangedGroups: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Grupo" : "grupo"} cambiado`
				: `${place === "first" ? "Grupos" : "grupos"} cambiados ${formatNumber(count)} veces`,
		cardHidHere: "Elemento heredado desactivado aquí",
		cardShowedHere: "Elemento heredado activado aquí",
		cardQuietPlace: "«Heredar elementos» desactivado",
		cardShowsThings: "«Heredar elementos» activado",
		cardHiding: "Cambiando lo que se hereda",
		cardHidTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Se" : "se"} cambió lo que se hereda${count === 1 ? "" : ` ${formatNumber(count)} veces`}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
