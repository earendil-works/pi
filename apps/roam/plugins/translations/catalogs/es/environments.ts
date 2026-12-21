// Spanish catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "es",
	messages: {
		tickRead: "Ver",
		tickUse: "Usar",
		tickWork: "Trabajar aquí",
		machines: "Equipos",
		thisDevice: "Este dispositivo",
		notHere: "Este equipo no está disponible aquí.",
		noUse: "No puedes usar este equipo aquí.",
		noWork: "Los agentes no pueden trabajar en este equipo aquí.",
		folderUnreachable: "No se puede acceder al equipo ahora, así que no se puede comprobar la carpeta.",
		folderMissing: (path: string) => `No hay ninguna carpeta ${path} en este equipo.`,
		notAFolder: (path: string) => `${path} es un archivo, no una carpeta.`,
		folderUnreadable: (path: string, why: string) => `No se puede leer la carpeta ${path}: ${why}`,
		scratchUnmade: (path: string, why: string) => `No se puede crear la carpeta temporal ${path}: ${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
