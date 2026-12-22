// Spanish catalog for pi.tools.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/tools";

export const catalog = {
	namespace: "pi.tools",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de programación",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de programación.",
		tickRead: "Ver qué herramientas están activadas y sus límites",
		tickUse: "Usar las herramientas activadas",
		tickEdit: "Activar y desactivar herramientas y cambiar sus límites",
		toolsNote:
			"Los agentes leen, escriben y editan archivos y ejecutan comandos en el equipo en el que trabaja su sesión.",
		toolRead: "Leer archivos",
		toolWrite: "Escribir archivos",
		toolEdit: "Editar archivos",
		toolBash: "Ejecutar comandos",
		toolBashLine: "También puede cambiar archivos.",
		outputLimits: "Límites de salida",
		maxLines: "Líneas",
		maxBytes: "Tamaño",
		limitsNote:
			"Las lecturas de archivos y los comandos devuelven hasta estos límites. Los comandos muestran las últimas líneas y guardan la salida completa en un archivo.",
		lines: (count: number) => (count === 1 ? "1 línea" : `${formatNumber(count)} líneas`),
		kilobytes: (count: number) => `${formatNumber(count)} KB`,
		cardRunning: (command: string) => `Ejecutando ${command}`,
		cardRan: (command: string) => `Se ejecutó ${command}`,
		cardSearching: (command: string) => `Buscando con ${command}`,
		cardSearched: (command: string) => `Se buscó con ${command}`,
		cardReading: (file: string) => `Leyendo ${file}`,
		cardRead: (file: string) => `Se leyó ${file}`,
		cardWriting: (file: string) => `Escribiendo ${file}`,
		cardWrote: (file: string) => `Se escribió ${file}`,
		cardEditing: (file: string) => `Editando ${file}`,
		cardEdited: (file: string) => `Se editó ${file}`,
		cardReadingNothing: "Leyendo un archivo",
		cardReadNothing: "Archivo leído",
		cardWritingNothing: "Escribiendo un archivo",
		cardWroteNothing: "Archivo escrito",
		cardEditingNothing: "Editando un archivo",
		cardEditedNothing: "Archivo editado",
		ranCommands: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Un" : "un"} comando ejecutado`
				: `${formatNumber(count)} comandos ejecutados`,
		readFiles: (count: number, place: "first" | "later") =>
			count === 1 ? `${place === "first" ? "Un" : "un"} archivo leído` : `${formatNumber(count)} archivos leídos`,
		wroteFiles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Un" : "un"} archivo escrito`
				: `${formatNumber(count)} archivos escritos`,
		editedFiles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Un" : "un"} archivo editado`
				: `${formatNumber(count)} archivos editados`,
		readLines: (from: number, to: number) => `Líneas ${from}–${to}`,
		readFrom: (from: number) => `Desde la línea ${from}`,
		exitCode: (code: number) => `código de salida ${code}`,
		timedOut: "tiempo agotado",
		cardAborted: "interrumpido",
		terminal: "Terminal",
		changes: "Cambios",
		content: "Contenido",
		error: "Error",
		copy: "Copiar",
		openLine: (line: number) => `Abrir la línea ${formatNumber(line)}`,
		showAllLines: (count: number) => (count === 1 ? "Mostrar todo" : `Mostrar las ${formatNumber(count)} líneas`),
		showFirstLines: (count: number) => `Mostrar las primeras ${formatNumber(count)} líneas`,
		showLastLines: (count: number) => `Mostrar las últimas ${formatNumber(count)} líneas`,
		fullOutput: (path: string) => `La salida completa está en ${path}`,
		noSuchFile: (path: string) => `${path} no existe.`,
		noPermission: (path: string) => `Se denegó el acceso a ${path}.`,
		isFolder: (path: string) => `${path} es una carpeta, no un archivo.`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
