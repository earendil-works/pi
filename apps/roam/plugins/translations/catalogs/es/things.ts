// Spanish catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";

export const catalog = {
	namespace: "pi.things",
	locale: "es",
	messages: {
		notGiven: "No tienes acceso a esto aquí.",
		notAvailable: "No disponible",
		noView: "Aquí aún no hay nada que muestre esto.",
		selectionUnknown: "Esta lista no está disponible.",
		targetNamesTooMany: "Se pidieron demasiados nombres a la vez.",
		catchingUp: "Esto se acaba de actualizar. Vuelve a intentarlo en un momento.",
		restoreInProgress: "Hay una restauración en curso: Pi no acepta cambios hasta que termine.",
		restoreUnderway: "Ya hay una restauración en curso.",
		restartToContinue: "Pi se actualizó mientras estaba en ejecución. Reinicia Pi para usar esta sesión.",
		unknownError: "Algo salió mal.",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`Esto necesita otra versión de ${title}${version === "" ? "" : ` (está instalada la ${version})`}. ${owner ? "Actualiza" : "Pide a un propietario que actualice"} ${title} o el plugin que muestra esto.`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} necesita otra versión de un plugin que usa. ${owner ? "Actualiza tus plugins." : "Pide a un propietario que actualice los plugins."}`,
		pluginMissing: (title: string, owner: boolean) =>
			`Esto necesita ${title}, que no está instalado. ${owner ? "Instálalo para usar esto." : "Pide a un propietario que lo instale."}`,
		pluginOff: (title: string, owner: boolean) =>
			`Esto necesita ${title}, que está desactivado. ${owner ? "Actívalo para usar esto." : "Pide a un propietario que lo active."}`,
		notReachable: "No se puede acceder a esto desde aquí.",
		tickPresent: "Presente",
		tickRequest: "Solicitar",
		tickMake: "Crear",
		tickMove: "Mover",
		tickHide: "Desactivar",
		tickRename: "Renombrar",
		tickShare: "Compartir",
		tickSetHome: "Elegir la app de inicio para todos",
		tickChange: "Gestionar el grupo",
		requestPlaceUnavailable: "El espacio de trabajo no está disponible.",
		requestAskerUnavailable: "La persona que lo solicita ya no está disponible.",
		requestSessionUnavailable: "La sesión que lo solicita ya no está disponible.",
		requestTypeUnavailable: "El tipo de solicitud no está disponible.",
		requestLifetime: "La solicitud no puede permanecer abierta tanto tiempo.",
		requestRecipients: "Uno o más destinatarios no pueden responder a esta solicitud.",
		requestNobody: "Nadie puede responder a esta solicitud.",
		requestQuorum: "Esta solicitud necesita más respuestas de las que pueden dar sus destinatarios.",
		requestSettled: "Esta solicitud ya está resuelta.",
		requestExpired: "Esta solicitud ha caducado.",
		requestNotReadable: "Esta solicitud ya no está disponible.",
		requestInputInvalid: "Los datos de la solicitud no son válidos.",
		requestAnswerInvalid: "La respuesta no es válida.",
		requestChooseAnswer: "Elige una de las respuestas ofrecidas.",
		notOffered:
			"No se puede añadir a esta persona aquí: primero dale un rol en un lugar que compartas con ella, o invítala.",
		groupNotOffered: "Este grupo del directorio no está disponible para nuevos accesos. Elige otro destinatario.",
		markBelow: "Ya se guardó aquí un valor más reciente.",
		groupNotManaged: "Los miembros de este grupo los cambia quien lo gestiona, no aquí.",
		ownersOnly: "Solo un propietario puede hacer esto.",
		ownerNotRemoved: "Aquí no se puede quitar a los propietarios.",
		personPluginManaged: "Esta persona la gestiona un complemento.",
		personLocallyManaged: "Esta persona se gestiona en Pi.",
		machineOwnerStays:
			"El propietario de este Pi sigue siendo propietario: el enlace de propietario inicia sesión con su cuenta.",
		fromAboveOnly: "Aquí solo se pueden desactivar o activar elementos heredados.",
		staysPrivate: "Este lugar sigue siendo Privado mientras sus agentes tengan un rol fuera de él.",
		ownerRow: "El rol de un propietario en Global viene de ser propietario: no se puede cambiar aquí.",
		roleUnknown: "Este rol no se ofrece aquí.",
		noRoleThere: "No tiene ningún rol aquí: dale uno primero.",
		linkNotShown:
			"Ahora no se puede mostrar a quién trajo este enlace (alguien aún está iniciando sesión con él, o su elemento ya no está): revócalo sin quitar a nadie.",
		leafHoldsNoWorkspaces: "Esto no contiene espacios de trabajo.",
		appliesOnlyBelow:
			"Esto solo se aplica a los espacios de trabajo creados debajo, y este lugar no contiene ninguno.",
		mayNotMake: "No puedes crear esto aquí.",
		makePeopleOnly: "Solo las personas crean esto: pídeselo a una persona.",
		makeAgentsNoUse: "Los agentes no pueden usar este tipo, así que no lo crean.",
		needsViewer: "Esto requiere el rol Lector aquí.",
		needsParticipant: "Esto requiere el rol Participante aquí.",
		needsEditor: "Esto requiere el rol Editor aquí.",
		needsAdmin: "Esto requiere el rol Administrador aquí.",
		makePrivateNeedsAdmin: "Los agentes solo crean esto como Privado donde tienen el rol Administrador.",
		elevationEnded: "Elige un fin que aún no haya pasado.",
		oneHere: "Este lugar ya tiene uno: edítalo.",
		notWorkspaceBelow: "Esto no es un espacio de trabajo inferior a este.",
		stillMaking: "Esto aún se está configurando. Vuelve a intentarlo en un momento.",
		restoreFromNearest: "Restáuralo desde el espacio de trabajo superior más cercano que no esté archivado.",
		mayNotMove:
			"Para moverlo necesitas el permiso Mover aquí y donde está ahora, y tener permisos de administrador sobre él.",
		mayNotMoveWorkspace:
			"Para moverlo necesitas el permiso Mover donde está ahora y a donde va, y tener permisos de administrador sobre él.",
		notMovedHere: "Este tipo de espacio de trabajo no puede ir aquí.",
		moveIntoItself: "Un espacio de trabajo no puede moverse dentro de sí mismo ni de un espacio de trabajo inferior.",
		makeRefused: "No se pudo crear: algo cambió mientras tanto. Vuelve a intentarlo.",
		keptArchived: "Esto está archivado. Restáuralo para volver a usarlo.",
		fixedStays: "Esto pertenece a su espacio de trabajo: no se puede quitar ni mover.",
		keptStaysPi: (file: string) =>
			`Establecido en el archivo ${file} de este Pi. Edita el archivo para cambiarlo o quitarlo.`,
		keptStaysAdmin: (file: string) => `Establecido por el administrador de este equipo en ${file}.`,
		keptStaysOrganization: (file: string) => `Establecido por tu organización en ${file}.`,
		staleConfig: "Su archivo de configuración cambió mientras tanto: se aplica el estado más reciente.",
		keptOtherwise: "Otro elemento ya tiene este ID: este archivo no lo mantiene.",
		keptChanged: "Este archivo ya no mantiene esto.",
		requirementLost: "No se pudo crear: algo que necesita ya no está disponible para ti. Vuelve a intentarlo.",
		aThing: "Un elemento",
		workspaces: "Espacios de trabajo",
		root: "Global",
		anAgent: "un agente",
		groupOutsideSubtree:
			"Este grupo pertenece a otro espacio de trabajo: solo se puede usar allí y en los inferiores.",
		notHere: "Esto no está aquí.",
		close: "Cerrar",
		policyNoMake: (by: string) =>
			by === "organization"
				? "La política de tu organización no permite crear esto."
				: "La política del dispositivo no permite crear esto.",
		policyNotListed: (by: string) =>
			by === "organization"
				? "La política de tu organización solo permite lo que enumeran sus archivos."
				: "La política del dispositivo solo permite lo que enumeran sus archivos.",
		policyNotAllowed: (by: string) =>
			by === "organization"
				? "No lo permite la política de tu organización"
				: "No lo permite la política del dispositivo",
		policyBeingChecked: "Comprobando",
		policyInvalid: (by: string) =>
			by === "organization"
				? "La política de tu organización para esto no se puede aplicar, así que no está disponible."
				: "La política del dispositivo para esto no se puede aplicar, así que no está disponible.",
		policyGone: "Esto ya no existe.",
		policyUnregistered: "No disponible mientras su complemento no esté cargado.",
		policyLocked: (by: string) =>
			by === "pi"
				? "Establecido en pi.json"
				: by === "organization"
					? "Establecido por la política de tu organización"
					: "Establecido por la política del dispositivo",
		policyUnavailable: "La política aún no se ha aplicado. Vuelve a intentarlo en un momento.",
		policyNotAppliedHere: "No se aplica aquí",
		policyBeingApplied: "Aplicando",
		policyNotApplied: (by: string) =>
			by === "pi"
				? "No se puede aplicar pi.json"
				: by === "organization"
					? "No se puede aplicar la política de tu organización"
					: "No se puede aplicar la política del dispositivo",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "No se puede leer la política de tu organización: lo que restringe no está disponible."
				: "No se puede leer la política del dispositivo: lo que restringe no está disponible.",
		policyBadMatcher: "No es una dirección web con host: el tipo no está disponible.",
		policyWorkspaceKind: "Los tipos de espacio de trabajo no se pueden restringir.",
		policyNotRestrictable: "Este tipo no se puede restringir.",
		policyValueNotSeeded: "Los valores y bloqueos solo son para un tipo del que Pi guarda un único elemento.",
		policyNoSuchField: "Este tipo no tiene ese campo.",
		policyFieldInvalid: "No es un valor válido para este campo.",
		policyNoLock: "Este tipo admite valores, no un bloqueo.",
		policyNotAThing: 'No es el nombre de un elemento: escribe "<kind>:<key>" o "<kind>".',
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "En su lugar, lo establece la política del dispositivo."
				: by === "organization"
					? "En su lugar, lo establece la política de tu organización."
					: "En su lugar, se establece en pi.json.",
		policyPushUnanswered: "El envío no terminó.",
		policyPushFailed: "El envío falló. Se volverá a intentar.",
		policyLockWaiting: (seed: string): string => `Esperando a ${seed}`,
		policyLockFieldFailed: (field: string): string => `No se puede aplicar ${field}`,
		policyLockNotHeld: "El almacenamiento no contiene el valor bloqueado.",
		policyLockFailed: "No se pudo aplicar.",
		policyNeedsRuns: (field: string): string =>
			`De este tipo solo se puede impedir la creación: no hay nada que ${field === "deny" ? "denegar" : "permitir"}, así que no está disponible.`,
		policyKept: (by: string) =>
			by === "pi"
				? "Lo mantiene pi.json."
				: by === "organization"
					? "Lo mantiene la política de tu organización."
					: "Lo mantiene la política del dispositivo.",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "Contiene algo mantenido por pi.json: sácalo primero."
				: by === "organization"
					? "Contiene algo mantenido por la política de tu organización: sácalo primero."
					: "Contiene algo mantenido por la política del dispositivo: sácalo primero.",
		renameFailed: (why: string) => `No funcionó: ${why}`,
		textTooLong: "El texto superaría la longitud permitida.",
		textUnconfirmed:
			"Las ediciones hechas mientras esta página estuvo inactiva mucho tiempo no se pudieron confirmar y no se guardaron.",
		textSplitsCharacter: "Un reemplazo dividiría un carácter.",
		textMoved: "El texto se reorganizó mientras tanto: vuelve a intentarlo.",
		textAgent: "Agente",
		textNotFound: "El texto de un reemplazo no está en el texto.",
		textNotUnique: "El texto de un reemplazo aparece más de una vez en el texto.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
