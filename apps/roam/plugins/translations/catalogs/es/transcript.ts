// Spanish catalog for pi.transcript.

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
const LIST = new Intl.ListFormat("es", { type: "conjunction" });

/** An amount as exact as it is worth reading: "$12.40", "$0.031", "$0.00". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[.!?]$/.test(why) ? why : `${why}.`;
}

export const catalog = {
	namespace: "pi.transcript",
	locale: "es",
	messages: {
		sessionView: "Conversación",
		denied: "No puedes leer esta conversación.",
		missing: "Esta conversación no está aquí.",
		messageUnavailable: "Este mensaje no está disponible.",
		composerUnavailable: "Desde aquí no puedes enviar mensajes a esta conversación.",
		loading: "Cargando…",
		loadingConversation: "Cargando la conversación…",
		earlier: "Mensajes anteriores",
		loadingEarlier: "Cargando mensajes anteriores…",
		start: "Inicio de la conversación",
		gap: "Cargar más",
		conversationFailed: "No se pudo cargar la conversación.",
		revealFailed: "No se pudo cargar este mensaje.",
		findingMessage: "Buscando el mensaje…",
		earlierFailed: "No se pudieron cargar los mensajes anteriores.",
		gapFailed: "No se pudieron cargar estos mensajes.",
		toEnd: "Ir al final",
		copyAnswer: "Copiar respuesta",
		copied: "Copiado",
		thought: "Pensó",
		note: "Nota",
		compacted: "Contexto compactado",
		handoff: "Contexto traspasado",
		viewSummaryLabel: "Contexto compactado, ver resumen",
		viewNoteLabel: "Contexto traspasado, ver nota",
		compactionSummary: "Resumen de la compactación",
		handoffNote: "Nota de traspaso",
		summaryTab: (entry: number) => `Resumen #${entry}`,
		handoffTab: (entry: number) => `Traspaso #${entry}`,
		reset: "Contexto nuevo",
		compacting: "Compactando el contexto…",
		cancelCompaction: "Cancelar",
		cancelCompactionLabel: "Cancelar compactación",
		stopped: "Detenido",
		answerFailed: "La respuesta falló",
		runFailed: "La ejecución terminó sin respuesta",
		pickModel: "Elegir un modelo",
		used: (tool: string, count: number) => `${tool} usado${count === 1 ? "" : ` ${formatNumber(count)} veces`}`,
		failures: (count: number) => (count === 1 ? "1 error" : `${formatNumber(count)} errores`),
		working: "Trabajando…",
		thinking: "Pensando…",
		steps: (count: number) => (count === 1 ? "1 paso" : `${formatNumber(count)} pasos`),
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)} ms`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1).replace(".", ",")} s`
					: ms < 60_000
						? `${Math.floor(ms / 1000)} s`
						: `${Math.floor(ms / 60_000)} min ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")} s`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`,
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `Ejecutando ${tool}`,
		statusParked: "En espera",
		statusError: "Error",
		statusInterrupted: "Interrumpido",
		statusCancelled: "Cancelado",
		ranScript: "Script ejecutado",
		runningScript: "Ejecutando un script",
		questionAsked: "El agente hizo una pregunta",
		questionAsking: "Haciendo una pregunta",
		elevationAsked: "El agente solicitó permisos de administrador",
		elevationAsking: "Solicitando permisos de administrador",
		elevationDropped: "El agente renunció a los permisos de administrador",
		elevationDropping: "Renunciando a los permisos de administrador",
		elevationEndedPlain: "Los permisos de administrador del agente terminaron",
		elevationExpired: (place: string) =>
			`Los permisos de administrador del agente en ${place} terminaron: se acabó su tiempo`,
		elevationTakenBack: (place: string) => `Se retiraron los permisos de administrador del agente en ${place}`,
		elevationTakenBackBy: (place: string, by: string) =>
			`${by} retiró los permisos de administrador del agente en ${place}`,
		elevationRemoved: (place: string) =>
			`Los permisos de administrador del agente en ${place} terminaron: se eliminó el lugar`,
		thingRequested: "El agente pidió un elemento",
		thingRequesting: "Pidiendo un elemento",
		questionReply: "Respuesta a una pregunta",
		questionResolved: "Pregunta respondida",
		questionDeclined: "Pregunta rechazada",
		questionExpired: "Pregunta caducada",
		questionClosed: "Pregunta cerrada",
		requestReply: "Actualización de la solicitud",
		requestStatusResolved: "Solicitud resuelta",
		requestStatusDeclined: "Rechazada",
		requestStatusExpired: "Caducada",
		requestStatusClosed: "Cerrada",
		answerYes: "Sí",
		answerNo: "No",
		answerAllow: "Permitir",
		settledAnswered: "Respondida",
		settledApproved: "Aprobada",
		ranScripts: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Script" : "script"} ejecutado`
				: `${formatNumber(count)} scripts ejecutados`,
		scriptCalls: (count: number, failed: number) =>
			`${count === 1 ? "1 llamada" : `${formatNumber(count)} llamadas`}${failed === 0 ? "" : `, ${formatNumber(failed)} ${failed === 1 ? "fallida" : "fallidas"}`}`,
		script: "Script",
		output: "Salida",
		stepsTitle: "Pasos",
		stepsEmpty: "Pulsa una ejecución del agente en la transcripción para ver sus pasos.",
		runFurther: "Esta ejecución está más atrás en la conversación.",
		loadEarlier: "Cargar mensajes anteriores",
		runGone: "Esta ejecución no está en esta conversación.",
		input: "Entrada",
		error: "Error",
		images: (count: number) => (count === 1 ? "Imagen" : "Imágenes"),
		noOutput: "Sin salida.",
		outputNotKept: "La salida de esta llamada no se conserva cuando termina.",
		runningNow: "En ejecución…",
		copy: "Copiar",
		detailGroup: "Transcripción",
		detail: "Nivel de detalle",
		detailHint: "Cuánto de cada turno muestra la transcripción",
		detailLevel: (level: number): string =>
			level === 1
				? "Solo respuestas"
				: level === 2
					? "Estándar"
					: level === 3
						? "Con razonamiento"
						: "Todos los pasos",
		message: "Mensaje",
		placeholder: "Escribe a Pi…",
		placeholderTo: (name: string) => `Escribe a ${name}…`,
		placeholderChat: "Escribe a las personas de aquí… @Pi para preguntar a Pi",
		chatMode: "Modo chat",
		chatModeOn: "Modo chat activado: los mensajes van a las personas de aquí. Menciona a @Pi para preguntar a Pi.",
		chatModeOff: "Modo chat desactivado: los mensajes van a Pi.",
		chatMessage: "Chat",
		noModelChosen: "No hay ningún modelo elegido",
		chooseModel: "Elegir modelo",
		restoresSubagent: "Al enviar se restaura este subagente",
		send: "Enviar",
		steer: "Dirigir",
		queue: "Poner en cola",
		sendToPi: "Enviar a Pi",
		sendToPeople: "Enviar a las personas",
		stop: "Detener",
		sendCommand: "Enviar mensaje",
		queueCommand: "Poner mensaje en cola",
		sendOtherCommand: "Enviar a Pi en modo chat; si no, a las personas",
		chatModeCommand: "Activar o desactivar el modo chat",
		stopCommand: "Detener el agente",
		stopRun: "Detener ejecución",
		detailCommand: "Nivel de detalle…",
		compactCommand: "Compactar contexto…",
		compactTitle: "Instrucciones personalizadas para el resumen (opcional)",
		compactNow: "Compactar ahora",
		compactWith: (instructions: string) => `Compactar con: ${instructions}`,
		commandsTitle: "Comandos",
		compactHint: "[instrucciones] · Compactar manualmente el contexto de la sesión",
		close: "Cerrar",
		draftNotSaved:
			"Este borrador no se puede guardar en este dispositivo: el almacenamiento del navegador está lleno o desactivado.",
		suggestions: "Sugerencias",
		nothingFound: "No se encontró nada",
		searching: "Buscando…",
		goInto: "Entrar en esta carpeta",
		more: "Más",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what}: ${warning}`,
		mentionOpensAfter: (what: string) => `, ${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `, ${what}: ${warning}`,
		unavailable: "Pi no puede leer esto",
		notRead: "Pi no pudo leer esto",
		pasted: "Pegado",
		pastedText: "texto pegado",
		lines: (count: number) => (count === 1 ? "1 línea" : `${formatNumber(count)} líneas`),
		quoted: "Respuesta citada:",
		quotedShort: "Cita:",
		quotedResponse: "respuesta citada",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, seleccionado. Pulsa ${key} para quitarlo`,
		chipRemoved: (name: string) => `Se quitó ${name}`,
		quote: "Citar",
		upload: "Subida",
		uploadedFile: "archivo",
		attach: "Adjuntar archivos",
		uploading: (name: string) => `Subiendo ${name}`,
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "Se subirá al enviar",
		sendingOnce: (files: number) =>
			files === 1
				? "Se enviará cuando el archivo se haya subido"
				: `Se enviará cuando se hayan subido ${formatNumber(files)} archivos`,
		attachNothing: "Aquí nada admite archivos.",
		handedUploading: "Subiendo archivos…",
		handedSending: "Enviando…",
		handedNotSent: "La sesión se creó, pero no se le pudo enviar este mensaje.",
		didntUpload: (name: string, why: string) => `${name} no se subió. ${sentence(why)}`,
		uploadsFailed: (sentences: readonly string[]) => sentences.join(" "),
		retry: "Reintentar",
		uploadGone: (name: string) =>
			`${name} no se subió: el destino de la subida ya no está disponible aquí. Vuelve a adjuntarlo.`,
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `No enviado: ${names[0]} empezó a subirse antes de una actualización. Envía cuando termine de subirse o quítalo.`
				: `No enviado: ${LIST.format(names)} empezaron a subirse antes de una actualización. Envía cuando terminen de subirse o quítalos.`,
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `No enviado: ${names[0]} se adjuntó antes de una actualización. Adjúntalo de nuevo o quítalo.`
				: `No enviado: ${LIST.format(names)} se adjuntaron antes de una actualización. Adjúntalos de nuevo o quítalos.`,
		leftOut: (names: readonly string[], limit: string) =>
			`${names.length === 1 ? "1 archivo no se adjuntó" : `${formatNumber(names.length)} archivos no se adjuntaron`}: ${LIST.format(names.map((name) => `${name} supera ${limit}`))}.`,
		dropFiles: "Suelta archivos para adjuntarlos",
		dropMentions: "Suelta para mencionar",
		modelRefused: (name: string, reason: string) => `No se eligió ${name}: ${reason}`,
		levelRefused: (level: string, reason: string) => `No se estableció el nivel de razonamiento ${level}: ${reason}`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Ayer ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)}, ${formatTime(at, CLOCK)}`,
		you: "Tú",
		messageRole: "mensaje",
		someone: "Alguien",
		anAgent: "Agente",
		subagentFailed: (name: string) => `${name} · fallido`,
		openSubagent: (name: string) => `Abrir ${name}`,
		subagentStopped: (name: string) => `${name} · detenido`,
		showMore: "Mostrar más",
		showLess: "Mostrar menos",
		imageOf: (index: number, count: number) => `Imagen ${formatNumber(index)} de ${formatNumber(count)}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		pictureFailed: "No se pudo cargar la imagen.",
		pictureCount: (index: number, count: number) => `${formatNumber(index)} de ${formatNumber(count)}`,
		pictureActions: "Acciones",
		pictureDownload: "Descargar",
		pictureOpen: "Abrir en una pestaña",
		pathChoose: "¿Cuál?",
		pathNotFound: (path: string, folder: string) => `No hay nada llamado ${path} en ${folder} ni en sus subcarpetas.`,
		pathNotThere: (path: string) => `${path} no está ahí.`,
		pathPartial: "La carpeta es grande: puede que la búsqueda no lo haya encontrado todo.",
		itemOpen: (name: string) => `Abrir ${name}`,
		itemNotAvailable: "No disponible",
		pictureClose: "Cerrar",
		picturePrevious: "Imagen anterior",
		pictureNext: "Imagen siguiente",
		queuedSteer: "En cola (dirigir)",
		queuedFollowUp: "En cola (seguimiento)",
		editQueued: "Editar",
		cancelQueued: "Cancelar",
		queuedGone: "Ese mensaje ya no estaba en cola.",
		contextSize: (size: number | null) => `/${size === null ? "–" : formatNumber(size, TOKENS)}`,
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `Contexto: ${formatNumber(used)} tokens`
				: `Contexto: ${formatNumber(used)} de ${formatNumber(size)} tokens usados`,
		contextName: "Contexto",
		contextUnknownName: "Contexto: se desconoce hasta que se carguen los mensajes anteriores",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)} usado`,
		contextUsed: "Usado",
		contextFree: "Libre",
		contextOf: (size: number) => `de ${formatNumber(size, TOKENS)}`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		cacheFigure: (rate: number | null) => `CH ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null
				? "Tasa de aciertos de caché: aún no hay solicitudes"
				: `Tasa de aciertos de caché: ${formatNumber(rate, PERCENT)}`,
		cacheName: "Tasa de aciertos de caché",
		cacheTitle: "Tasa de aciertos de caché de la última solicitud",
		cacheRead: "Desde la caché",
		cacheWritten: "Escrito en la caché",
		cacheMissed: "Sin caché",
		cacheConversation: "Esta conversación",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => formatNumber(amount, KILODOLLARS),
		costFigureName: (amount: number) => `Costo de esta sesión: ${exactDollars(amount)}`,
		costName: "Costo",
		costTitle: "Costo de esta sesión",
		costAgentTitle: (name: string) => `Costo, ${name}`,
		costAgents: "Por agente",
		costSession: "Sesión",
		costMain: "Agente principal",
		costHere: "este",
		costInput: "Entrada",
		costOutput: "Salida",
		costCacheRead: "Lecturas de caché",
		costCacheWrite: "Escrituras en caché",
		costLast: "Última respuesta",
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
