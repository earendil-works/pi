// Spanish catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, hoy and ayer. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "es",
	messages: {
		kindTitle: "Copia de seguridad",
		tickManage: "Gestionar",
		enabled: "Hacer copia de seguridad de este Pi",
		enabledSoon: "Próximamente: aún no se pueden activar las copias de seguridad.",
		where: "Dónde se guardan las copias de seguridad",
		saveRecoveryKey:
			"Guarda tu clave de recuperación en un lugar seguro; la necesitarás para restaurar tus credenciales.",
		newPlace: "Otra carpeta u otro equipo es una copia de seguridad nueva: cada sesión se sube allí completa.",
		chooseTarget: "Elegir",
		otherTarget: (type: string) => `Un destino de tipo ${type}`,
		clear: "Borrar",
		notYet: "Aún sin copia de seguridad",
		sessions: "Sesiones",
		sessionsSynced: "Con copia de seguridad",
		sessionsRetrying: "Reintentando",
		sessionsPaused: "En pausa",
		sessionsStopped: "Detenidas",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "Con copia de seguridad",
		sessionStoppedWhy: (error: string) => `Detenida: ${error}`,
		piSynced: "Con copia de seguridad",
		piStoppedWhy: (error: string) => `Detenido: ${error}`,
		uploading: "Subiendo",
		retryingWhy: (error: string) => `Reintentando: ${error}`,
		pausedOff: "En pausa: la copia de seguridad está desactivada",
		pausedNoTarget: "En pausa: no se ha elegido ningún lugar",
		since: (at: number) => `Desde el ${formatTime(at, WHEN)}`,
		more: "Más sesiones",
		aSession: "Una sesión",
		noSession: "Esta sesión ya no existe.",
		targetSuperseded: "Se ha guardado una elección más reciente de dónde se guardan las copias de seguridad.",
		policyWaitsForTarget: "Está a la espera de un destino válido.",
		policyNameOrganization:
			"Indica la organización: un destino de Radius en un archivo debe decir de quién es la cuenta.",
		policyTargetFailed: "No se pudo abrir el destino.",
		policyMachineByKey: 'Indica el equipo de la carpeta por su clave: { "thing": "<tipo>:<clave>" }.',
		folder: "Una carpeta",
		radius: "Tu cuenta de Radius",
		useRadius: "Hacer la copia de seguridad en tu cuenta de Radius",
		radiusSetup: "Inicia sesión en Global → Conexión con Radius para hacer aquí la copia de seguridad.",
		radiusOwner:
			"Un propietario debe iniciar sesión en Global → Conexión con Radius para hacer aquí la copia de seguridad.",
		restoreWhy: "Restaurar un Pi desde su copia de seguridad",
		restoreFolder: "Una carpeta",
		restoreOnMachine:
			"La carpeta de una copia de seguridad está en uno de los equipos de este Pi. Si está en un equipo que omitiste, añade primero ese equipo.",
		restoreOnlyThisDevice:
			"Solo está conectado este dispositivo. Si la copia de seguridad está en otro equipo, añádelo primero con «Añadir un equipo».",
		restoreMachineReady: "Listo",
		restoreMachineUnavailable: "No disponible",
		restoreAddMachine: "Añadir un equipo",
		restoreWhose: "¿De quién es la copia de seguridad?",
		restoreNone: "Ahí no hay ninguna copia de seguridad de un Pi.",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "Última copia de seguridad desconocida"
					: days <= 0
						? `Última copia de seguridad: hoy, ${formatTime(at, CLOCK)}`
						: days === 1
							? `Última copia de seguridad: ayer, ${formatTime(at, CLOCK)}`
							: `Última copia de seguridad: ${formatTime(at, WHEN)}`
			} · ${sessions === 1 ? "1 sesión" : `${formatNumber(sessions)} sesiones`}`,
		restoreUnnamed: "Un Pi",
		restoreKey: "Clave de recuperación",
		restoreKeyNote:
			"Opcional: la clave de recuperación del Pi anterior conserva sus credenciales. Sin ella, tendrás que volver a iniciar sesión en cada una.",
		restoreKeyShow: "Mostrar",
		restoreKeyHide: "Ocultar",
		restoreKeyWrong:
			"Esa clave no abre las credenciales de esta copia de seguridad. No ha cambiado nada: este Pi sigue siendo nuevo.",
		restoreBack: "Atrás",
		restoreDone: "Restaurando tu Pi… Esta página se recargará cuando esté listo.",
		radiusSignedOut: "Este Pi no tiene ahora la sesión iniciada en Radius.",
		radiusOtherOrganization:
			"Este Pi ha iniciado sesión en una organización de Radius distinta de la que contiene sus copias de seguridad.",
		noTargetType: (type: string) => `Aquí no hay ningún destino de copia de seguridad de tipo ${type}.`,
		badTargetSettings: (reason: string) =>
			`Estos ajustes no son válidos para el destino de la copia de seguridad: ${reason}`,
		machineUnavailable: "Ahora no se puede acceder al equipo de esta carpeta.",
		folderMissing: (path: string) =>
			`La carpeta ${path} no está disponible ahora (¿una unidad o un recurso compartido sin conectar?).`,
		notAFolder: (path: string) => `${path} no es una carpeta.`,
		noAccess: (path: string) => `Pi no tiene permiso para escribir en ${path}.`,
		notAbsolute: (path: string) =>
			`${path} no es una ruta completa: empiézala en la raíz del sistema de archivos del equipo.`,
		insidePiData: "Una copia de seguridad no puede ir dentro de la carpeta de datos del propio Pi.",
		noTarget: "Elige primero dónde se guardan las copias de seguridad.",
		notNewPi: "Este Pi no es nuevo: una restauración reemplazaría lo que contiene.",
		noBackupThere: (device: string) => `Aquí no hay ninguna copia de seguridad de ${device}.`,
		restoring: "Ya hay una restauración en curso.",
		uploadFailed: "Error al subir.",
		stoppedDiverged:
			"Otro Pi continuó antes esta sesión: el historial de la copia de seguridad no es el de esta sesión.",
		stoppedBehind: "Esta sesión perdió cambios que su copia de seguridad ya contiene.",
		stoppedRefused: "El destino de la copia de seguridad rechazó una subida.",
		invalidTarget: "El destino de la copia de seguridad no se puede usar hasta que lo cambies.",
		catchUpFailed:
			"Hace 7 días que no se puede hacer la copia de seguridad de esta sesión. Al abrirla se vuelve a intentar.",
		restoreCancelled: "Se canceló la restauración. No ha cambiado nada: este Pi sigue siendo nuevo.",
		restoreFailed: "La restauración falló. No ha cambiado nada: este Pi sigue siendo nuevo.",
		restoreStaged: "La restauración terminó: Pi se reinicia con los datos restaurados.",
		restoreReloaded:
			"La restauración se detuvo: se recargó el complemento de copia de seguridad. No ha cambiado nada: este Pi sigue siendo nuevo.",
		restoreStuck:
			"La restauración falló después de marcar el Pi restaurado, y no se pudo quitar la marca. Pi no acepta cambios ahora, y su próximo arranque puede convertirlo en el Pi restaurado.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Restaurando tu Pi…"
				: `Restaurando tu Pi… ${formatNumber(done)} de ${formatNumber(total)} sesiones`,
		restoreElsewhere: "Los cambios hechos en otro lugar durante la restauración no se conservan.",
		restoreCancel: "Cancelar",
		notSupervised:
			"Nada volvería a iniciar este Pi después de la restauración: se ejecuta en primer plano (pi-roam server). Inícialo con pi-roam start y después restaura.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
