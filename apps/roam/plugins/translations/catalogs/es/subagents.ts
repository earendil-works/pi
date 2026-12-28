// Spanish catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";

const COUNTS = new Intl.ListFormat("es", { type: "unit" });

export const catalog = {
	namespace: "pi.subagents",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de subagentes",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no inician subagentes (los mensajes ya enviados siguen llegando).",
		tickRead: "Ver qué interruptores están activados",
		tickUse: "Iniciar subagentes y enviarles mensajes",
		tickEdit: "Activar y desactivar los interruptores",
		toolsNote: "Los agentes delegan partes de una tarea en subagentes y reciben sus informes.",
		switchLabel: "Iniciar subagentes y enviarles mensajes",
		listTitle: "Subagentes",
		runningCount: (count: number) => `${formatNumber(count)} en ejecución`,
		failedCount: (count: number) => (count === 1 ? "1 fallido" : `${formatNumber(count)} fallidos`),
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}: ${COUNTS.format(counts)}`,
		filter: "Filtrar por nombre",
		groupFailed: "Fallidos",
		failedOther: "Terminó sin respuesta",
		groupRunning: "En ejecución",
		groupDone: "Terminados",
		archiveDone: "Archivar todos",
		archived: "Archivados",
		noArchived: "No hay subagentes archivados",
		forked: "Bifurcado desde la conversación principal",
		working: "Trabajando",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`
					: `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} min`,
		archiveOne: (name: string) => `Archivar ${name}`,
		tabTitle: "Subagente",
		restoreOne: (name: string) => `Restaurar ${name}`,
		unavailable: "No disponible",
		openSubagent: "Abrir subagente…",
		spawned: (name: string) => `Subagente ${name} iniciado`,
		spawnedUnnamed: "Subagente iniciado",
		spawning: (name: string) => `Iniciando el subagente ${name}`,
		spawningUnnamed: "Iniciando un subagente",
		itemStarted: "Iniciado",
		calls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Llamada" : "llamada"} a un subagente`
				: `${formatNumber(count)} llamadas a subagentes`,
		messaged: (name: string) => `Mensaje enviado a ${name}`,
		messagedUnnamed: "Mensaje enviado a un subagente",
		readAnswer: (name: string) => `Respuesta de ${name} leída`,
		readAnswerUnnamed: "Respuesta de un subagente leída",
		updated: (name: string) => `${name} actualizado`,
		updatedUnnamed: "Subagente actualizado",
		stoppedAgent: (name: string) => `${name} detenido`,
		stoppedUnnamed: "Subagente detenido",
		archivedAgent: (name: string) => `${name} archivado`,
		archivedUnnamed: "Subagente archivado",
		called: "Llamada a un subagente",
		listed: "Subagentes listados",
		openAgent: (name: string) => `Abrir la transcripción de ${name}`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} trabajando`,
		groupFinished: (names: string) => `${names} terminado`,
		startedWorking: (name: string) => `${name} empezó a trabajar`,
		finishedAgent: (name: string) => `${name} terminó`,
		failedAgent: (name: string) => `${name} falló`,
		agentStopped: (name: string) => `${name} detenido`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
