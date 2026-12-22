// Spanish catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const LIST = new Intl.ListFormat("es", { type: "conjunction" });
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
	locale: "es",
	messages: {
		title: "Información de la sesión",
		loading: "Cargando…",
		refresh: "Actualizar",
		noAccess:
			"Necesitas el rol Editor en esta sesión para abrir la información de la sesión, ya que muestra el prompt de los agentes y todos los almacenes de la sesión.",
		conversation: "Conversación",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "Principal",
		copy: "Copiar",
		copied: "Copiado",
		none: "Ninguno",
		yes: "Sí",
		no: "No",
		tabOverview: "Resumen",
		tabTrace: "Traza",
		tabPrompt: "Prompt",
		tabContext: "Contexto",
		tabTasks: "Tareas",
		tabData: "Datos",
		tabs: "Secciones de la información de la sesión",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `~${formatNumber(n, COMPACT)} tokens`,
		chars: (n: number) => (n === 1 ? "1 carácter" : `${formatNumber(n)} caracteres`),
		entry: (n: number) => `Entrada ${formatNumber(n)}`,

		// Overview
		session: "Sesión",
		sessionId: "ID de la sesión",
		mainConversation: "Conversación principal",
		model: "Modelo",
		modelProvider: "Proveedor de modelos",
		thinking: "Razonamiento",
		location: "Ubicación",
		conversations: "Conversaciones",
		runState: "Estado de ejecución",
		lastActivity: "Última actividad",
		workerProcess: "Proceso de trabajo",
		pid: "ID del proceso",
		runtime: "Entorno de ejecución",
		uptime: "Tiempo en ejecución",
		memory: "Memoria (RSS)",
		heap: "Heap de JavaScript",
		heapOf: (used: number, total: number) => `${formatBytes(used)} de ${formatBytes(total)}`,
		storage: "Almacenamiento",
		folder: "Carpeta",
		storageNote:
			"La carpeta privada del proceso de trabajo: su almacén guarda las conversaciones, entradas, documentos y tareas de Durable.",
		durable: "Durable",
		scheduling: "Planificación",
		workToRun: "Trabajo pendiente",
		nextWake: "Próximo despertar",
		liveTasks: "Tareas activas",
		submissions: "Entradas en cola y colocadas",
		usage: "Uso",
		usageNote: "Las llamadas al modelo de todas las conversaciones, incluidas las fallidas y las interrumpidas.",
		input: "Entrada",
		output: "Salida",
		cacheRead: "Lectura de caché",
		cacheWrite: "Escritura en caché",
		cost: "Costo",
		runSettings: "Ajustes de ejecución",

		// Trace
		runs: "Ejecuciones",
		modelCalls: "Llamadas al modelo",
		toolCalls: "Llamadas a herramientas",
		errors: "Errores",
		cacheHit: "Aciertos de caché",
		contextPerRequest: "Contexto por solicitud",
		contextPerRequestNote:
			"Tokens de entrada de cada llamada al modelo; la parte más oscura se leyó de la caché del proveedor.",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)} tokens, ${formatNumber(cached, COMPACT)} de la caché`,
		earlierRun: "Empezó antes de las entradas cargadas",
		loadEarlier: "Cargar entradas anteriores",
		noEntries: "Aún no hay nada aquí.",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `se ${set.length === 1 ? "definió" : "definieron"} ${LIST.format(set)}` : undefined,
				removed.length > 0
					? `se ${removed.length === 1 ? "quitó" : "quitaron"} ${LIST.format(removed)}`
					: undefined,
				toolsAdded > 0
					? `${formatNumber(toolsAdded)} ${toolsAdded === 1 ? "herramienta añadida" : "herramientas añadidas"}`
					: undefined,
				toolsRemoved > 0
					? `${formatNumber(toolsRemoved)} ${toolsRemoved === 1 ? "herramienta quitada" : "herramientas quitadas"}`
					: undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "Prompt cambiado" : `Prompt cambiado: ${parts.join("; ")}`;
		},
		compacted: "Contexto compactado",
		reset: "Contexto restablecido",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "Llamadas que hizo el script: sus duraciones, una detrás de otra.",
		started: "Inicio",
		took: "Duración",
		stopReason: "Motivo de parada",
		respondedAs: "Respondió como",
		api: "API",
		reasoning: "Razonamiento",
		text: "Texto",
		thinkingChars: "Razonamiento",
		calls: "Llamadas",
		call: "Llamada",
		outcome: "Resultado",
		ok: "OK",
		failed: "Error",
		unfinished: "Sin terminar",
		arguments: "Argumentos",
		role: "Rol",
		called: "Hora de la llamada",
		noResultYet: "Pendiente",
		noResultYetNote: "Aún no hay resultado: sigue en ejecución, o la ejecución se detuvo antes de responder",
		images: "Imágenes",
		error: "Error",
		showEntry: "Mostrar entrada",
		hideEntry: "Ocultar entrada",
		task: "Tarea",

		// Prompt
		promptInEffect: "Prompt del sistema vigente",
		promptNote:
			"Reproducido a partir de las entradas pi.system del contexto: exactamente lo que se envió al modelo, en su orden.",
		sectionCount: (n: number) => (n === 1 ? "1 sección" : `${formatNumber(n)} secciones`),
		copyPrompt: "Copiar el prompt",
		toolsInEffect: "Herramientas vigentes",
		toolCount: (n: number) => (n === 1 ? "1 herramienta" : `${formatNumber(n)} herramientas`),
		renderedNothing: "Secciones sin nada que mostrar ahora",
		agent: "Agente",
		workingFolder: "Carpeta de trabajo",
		turnLimit: "Límite de turnos",
		instructions: "Instrucciones",
		compaction: "Compactación",
		extensions: "Extensiones",
		offered: "Ofrecidas al modelo",
		callable: "Invocables desde scripts",
		hooks: "Hooks",
		systemEntries: "Entradas del sistema",

		// Context
		nextRequest: "Contexto de la próxima solicitud",
		contextNote:
			"Tamaños estimados a partir de los caracteres (unos 4 por token); los tokens de la última solicitud son los del proveedor.",
		startsAt: "Empieza en",
		start: "El inicio de la conversación",
		lastRequest: "Última solicitud",
		messages: "Mensajes",
		roleSystem: "Sistema",
		roleUser: "Usuario",
		roleAssistant: "Asistente",
		roleToolResult: "Resultados de herramientas",
		tool: "Herramienta",
		size: "Tamaño",

		// Tasks
		tasksNote:
			"Las tareas activas de Durable, a medida que cambian: la generación de cada ejecución, sus llamadas a herramientas, compactaciones y subagentes.",
		noTasks: "No hay tareas activas: nada se ejecuta ni espera.",
		state: "Estado",
		background: "en segundo plano",
		aborting: "interrumpiendo",
		scheduler: "Planificador",
		blocked: (reason: string) => `Bloqueada: ${reason}`,
		waitingOn: (tasks: readonly string[]) => `Esperando a ${LIST.format(tasks)}`,
		sleepingUntil: (at: number) => `En reposo hasta las ${formatTime(at, CLOCK)}`,

		// Data
		documents: "Documentos",
		record: "Registro de la conversación",
		agentThing: "Elemento del agente (las filas del servidor)",
		entries: "Entradas",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
