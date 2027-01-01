// Spanish catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "es",
	messages: {
		resize: "Cambiar tamaño",
		close: (pane: string) => `Cerrar ${pane}`,
		closeTab: "Cerrar",
		closeOthers: "Cerrar las demás",
		closeRight: "Cerrar las de la derecha",
		closeAll: "Cerrar todas",
		openTabs: (count: number) => `Pestañas · ${formatNumber(count)}`,
		unseen: "con novedades",
		tabs: "Pestañas",
		groupMenu: "Acciones de pestañas",
		tabMenu: (tab: string) => `Acciones de ${tab}`,
		backToTabs: "Volver a las pestañas",
		focusLeft: "Enfocar el panel de la izquierda",
		focusRight: "Enfocar el panel de la derecha",
		focusUp: "Enfocar el panel de arriba",
		focusDown: "Enfocar el panel de abajo",
		moveLeft: "Mover el panel a la izquierda",
		moveRight: "Mover el panel a la derecha",
		moveUp: "Mover el panel hacia arriba",
		moveDown: "Mover el panel hacia abajo",
		splitRight: "Dividir el panel a la derecha",
		splitDown: "Dividir el panel hacia abajo",
		closePane: "Cerrar el panel",
		zoomPane: "Maximizar el panel",
		previousTab: "Pestaña anterior",
		nextTab: "Pestaña siguiente",
		goToTab: "Ir a la pestaña…",
		selectAll: "Seleccionar todo",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
