// Spanish catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "es",
	messages: {
		connectedApps: "Apps conectadas",
		intro: (days: number) =>
			`Conecta un cliente MCP a un espacio de trabajo para que actúe en tu nombre. Nunca tendrá más permisos que tú. Los tokens caducan tras ${formatNumber(days)} días sin usarse.`,
		yourApps: "Tus apps",
		noApps: "No has conectado ninguna app.",
		connectApp: "Conectar una app…",
		thisPi: "Este Pi",
		allowGuests: "Permitir que las personas invitadas conecten apps",
		guestPolicy:
			"Si la opción está desactivada, solo los propietarios pueden conectar apps. Las apps que ya conectaron las personas invitadas quedan en pausa hasta que vuelvas a activar la opción.",
		paused:
			"Un propietario desactivó el acceso de las personas invitadas. Tus apps están en pausa, pero aún puedes revocar su acceso.",
		appLimit: (limit: number) =>
			`Revoca el acceso de una app antes de conectar otra. Puedes tener hasta ${formatNumber(limit)} apps conectadas.`,
		connectTitle: "Conectar una app",
		appName: "Nombre de la app",
		workspace: "Espacio de trabajo",
		chooseWorkspace: "Elegir un espacio de trabajo…",
		searchWorkspaces: "Buscar espacios de trabajo",
		noWorkspaces: "No hay espacios de trabajo disponibles.",
		noMatches: "No hay coincidencias.",
		role: "Rol máximo",
		viewer: "Lector",
		participant: "Participante",
		editor: "Editor",
		admin: "Administrador",
		readOnly: "Solo lectura",
		readOnlyHint: "Bloquear los cambios aunque el rol los permita.",
		descendants: "Incluir los espacios de trabajo inferiores a este",
		limit: "Concede a esta app solo los permisos que necesita. Verás su token una sola vez.",
		connect: "Conectar",
		setup: (name: string) => `Configurar ${name}`,
		direct:
			"Conéctate directamente a este Pi a través de localhost o de una conexión HTTPS de confianza. No se admiten servidores intermediarios.",
		instructions:
			"En tu cliente MCP, elige «Streamable HTTP» y usa esta URL del servidor. Como valor del encabezado Authorization, escribe Bearer seguido de un espacio y del token.",
		serverUrl: "URL del servidor",
		copyUrl: "Copiar URL del servidor",
		token: "Token de la app",
		copyToken: "Copiar token",
		copied: "Copiado",
		copyFailed: "No se pudo copiar. Selecciona el texto y cópialo manualmente.",
		once: "Antes de cerrar, guarda el token en el almacén de secretos de la app. No podrás volver a verlo. Nunca lo incluyas en una URL ni en un chat.",
		done: "Listo",
		below: (place: string) => `${place} y los lugares inferiores`,
		roleLimit: (role: string) => `Rol máximo: ${role}`,
		readLimit: (role: string) => `Rol máximo: ${role} · Solo lectura`,
		neverUsed: "Nunca se ha usado",
		lastUsed: (at: number) => `Último uso: ${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `Revocar el acceso de ${name}`,
		revokeTitle: (name: string) => `¿Revocar el acceso de «${name}»?`,
		revokeHint: "Este token dejará de funcionar. La actividad anterior seguirá apareciendo aquí.",
		revoke: "Revocar",
		revoked: (name: string) => `Se revocó el acceso de ${name}`,
		activity: "Actividad reciente",
		noActivity: "Aún no hay actividad de las apps.",
		started: (at: number) => `Iniciada · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `Completada · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `Error · ${formatTime(at, WHEN)}`,
		loadMore: "Cargar más",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
