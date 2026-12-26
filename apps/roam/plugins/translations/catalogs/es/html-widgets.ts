// Spanish catalog for pi.html-widgets.

import { formatBytes, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "es",
	messages: {
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Leer",
		tickWrite: "Escribir",
		tickSource: "Leer el código fuente",
		frameTitle: "El widget",
		version: (version: number) => `Versión ${version}`,
		makeHtml: "HTML",
		makeMissing: "Pega el HTML del widget.",
		noVersion: "Esta versión del widget no está aquí.",
		noSignIn: "Para abrir un widget hay que iniciar sesión.",
		editNotFound: "El texto de un reemplazo no está en el widget.",
		editNotUnique: "El texto de un reemplazo aparece más de una vez en el widget.",
		editEmpty: "Los cambios dejarían el widget vacío.",
		tooLarge: "El widget superaría los 2 MiB.",
		stateRefused: "El cambio que el widget hace en su estado no es válido.",
		stateTooLarge: "El estado del widget superaría 1 MiB.",
		downloadTitle: "¿Guardar este archivo?",
		downloadText: "El widget quiere guardar un archivo en tu dispositivo.",
		downloadSize: (bytes: number) => formatBytes(bytes),
		downloadAct: "Guardar",
		toolsTitle: "Herramientas de widgets",
		toolsNote: "Los agentes crean widgets para las personas: gráficos, formularios, pequeñas herramientas.",
		toolsHidden:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de widgets.",
		toolRead: "Leer cómo está hecho un widget",
		toolWrite: "Reescribir widgets",
		toolWriteLine: "Sustituye todo el widget por una versión nueva.",
		toolEdit: "Editar widgets",
		toolEditLine: "Una versión nueva con partes cambiadas.",
		toolState: "Leer los datos guardados",
		toolStateLine: "Lo que las personas introdujeron o hicieron en un widget.",
		toolChangeState: "Cambiar los datos guardados",
		toolErrors: "Ver qué falla en un widget",
		toolFrames: "Ver quién tiene abierto un widget",
		toolRun: "Ejecutar código en widgets abiertos",
		toolRunLine: "Se ejecuta en la pantalla de quien tenga abierto el widget.",
		toolMake: "Crear widgets",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
