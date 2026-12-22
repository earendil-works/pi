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
		newPlace:
			"Si eliges otra carpeta u otro equipo, empieza una copia de seguridad nueva y cada sesión se sube completa.",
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
		pausedNoTarget: "En pausa hasta que elijas dónde se guardan las copias de seguridad",
		since: (at: number) => `Desde el ${formatTime(at, WHEN)}`,
		more: "Más sesiones",
		aSession: "Una sesión",
		noSession: "Esta sesión ya no existe.",
		targetSuperseded: "Se ha guardado una elección más reciente de dónde se guardan las copias de seguridad.",
		policyWaitsForTarget: "La copia de seguridad sigue desactivada hasta que su destino sea válido.",
		policyNameOrganization:
			"Añade la organización al destino de Radius. En un archivo, debe indicar en qué cuenta se guardan las copias.",
		policyTargetFailed: "No se pudo abrir el destino de la copia de seguridad.",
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
			"Elige la carpeta de la copia de seguridad en uno de los equipos de este Pi. Si su equipo no aparece, añádelo primero.",
		restoreOnlyThisDevice:
			"Solo está conectado este dispositivo. Si la copia de seguridad está en otro equipo, añádelo primero con «Añadir un equipo».",
		restoreMachineReady: "Listo",
		restoreMachineUnavailable: "No disponible",
		restoreAddMachine: "Añadir un equipo",
		restoreWhose: "¿Qué Pi quieres restaurar?",
		restoreNone: "La carpeta o la cuenta que elegiste no tiene copias de seguridad de ningún Pi.",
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
			"Opcional. Introduce la clave de recuperación del Pi anterior para conservar sus credenciales. Sin ella, tendrás que volver a iniciar sesión en cada servicio.",
		restoreKeyShow: "Mostrar",
		restoreKeyHide: "Ocultar",
		restoreKeyWrong:
			"Esa clave de recuperación no abre las credenciales de esta copia de seguridad. Revísala o déjala vacía para restaurar sin ellas. No ha cambiado nada.",
		restoreBack: "Atrás",
		restoreDone: "Restaurando tu Pi… Esta página se recargará cuando esté listo.",
		radiusSignedOut: "Este Pi no tiene la sesión iniciada en Radius. Inicia sesión en Global → Conexión con Radius.",
		radiusOtherOrganization:
			"Este Pi ha iniciado sesión en una organización de Radius distinta de la que contiene sus copias de seguridad. Inicia sesión en esa organización en Global → Conexión con Radius.",
		noTargetType: (type: string) => `Este Pi no tiene ningún destino de copia de seguridad de tipo ${type}.`,
		badTargetSettings: (reason: string) =>
			`Estos ajustes no son válidos para el destino de la copia de seguridad: ${reason}`,
		machineUnavailable: "No se puede conectar con el equipo de esta carpeta. Comprueba que esté en línea.",
		folderMissing: (path: string) =>
			`No se encuentra la carpeta ${path}. Comprueba que su unidad o recurso compartido de red esté conectado.`,
		notAFolder: (path: string) => `${path} no es una carpeta.`,
		noAccess: (path: string) => `Pi no tiene permiso para escribir en ${path}. Elige otra carpeta.`,
		notAbsolute: (path: string) =>
			`${path} no es una ruta completa. Escribe una que empiece por / (o por una unidad, como C:\\, en Windows).`,
		insidePiData: "Elige una carpeta fuera de la carpeta de datos del propio Pi.",
		noTarget: "Elige primero dónde se guardan las copias de seguridad.",
		notNewPi: "Este Pi ya tiene sesiones. Una copia de seguridad solo se puede restaurar en un Pi nuevo.",
		noBackupThere: (device: string) => `Aquí no hay ninguna copia de seguridad de ${device}.`,
		restoring: "Ya hay una restauración en curso.",
		uploadFailed: "Error al subir.",
		stoppedDiverged: "Otro Pi cambió antes esta sesión, así que su copia de seguridad ya no coincide con ella.",
		stoppedBehind: "La copia de seguridad tiene cambios que esta sesión ya no tiene.",
		stoppedRefused: "El destino de la copia de seguridad rechazó una subida.",
		invalidTarget: "El destino de la copia de seguridad no se puede usar hasta que lo cambies.",
		catchUpFailed:
			"Hace 7 días que no se puede hacer la copia de seguridad de esta sesión. Ábrela para volver a intentarlo.",
		restoreCancelled: "Se canceló la restauración. No ha cambiado nada.",
		restoreFailed: "La restauración falló. No ha cambiado nada. Vuelve a intentarlo.",
		restoreStaged: "La restauración terminó. Pi se está reiniciando…",
		restoreReloaded:
			"La restauración se detuvo porque se recargó el complemento de copia de seguridad. No ha cambiado nada. Vuelve a intentarlo.",
		restoreStuck:
			"La restauración falló a medias y no se pudo deshacer. Pi no acepta cambios hasta que se reinicie, y puede arrancar de nuevo como el Pi restaurado.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Restaurando tu Pi…"
				: `Restaurando tu Pi… ${formatNumber(done)} de ${formatNumber(total)} sesiones`,
		restoreElsewhere: "Los cambios hechos en otro lugar durante la restauración no se conservan.",
		restoreCancel: "Cancelar",
		notSupervised:
			"Pi se ejecuta en primer plano (pi-roam server), así que nada lo volvería a iniciar después de la restauración. Inícialo con pi-roam start y después restaura.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
