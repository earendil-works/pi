// Spanish catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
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
		newest: "Más reciente",
		goToNewest: "Ir a la más reciente",
		errors: (count: number) => (count === 1 ? "1 error" : `${formatNumber(count)} errores`),
		makeHtml: "HTML",
		makeMissing: "Pega el HTML del widget.",
		noVersion: "Esta versión del widget no existe.",
		noSignIn: "Inicia sesión para abrir este widget.",
		editNotFound: "El texto de un reemplazo no está en el widget.",
		editNotUnique: "El texto de un reemplazo aparece más de una vez en el widget.",
		editEmpty: "Los cambios dejarían el widget vacío.",
		tooLarge: "El widget superaría los 2 MiB. Acorta su HTML y vuelve a intentarlo.",
		stateRefused: "El widget intentó un cambio no válido en su estado, así que no se guardó nada.",
		stateTooLarge: "El estado del widget superaría 1 MiB, así que no se guardó nada.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
