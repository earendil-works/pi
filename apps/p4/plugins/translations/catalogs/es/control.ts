// Spanish catalog for pi.control.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/control";

export const catalog = {
	namespace: "pi.control",
	locale: "es",
	messages: {
		noWork:
			"Para aplicar, reiniciar, activar o desactivar complementos y cambiar fuentes de complementos, los agentes de esta sesión necesitan el permiso «Trabajar aquí» en Este dispositivo.",
		notStartable: (problems: string) =>
			`No se ha reiniciado: el servidor no arrancaría con el checkout tal como está; sigue en ejecución. ${problems}`,
		olderBase:
			"No se ha reiniciado: el servidor ejecuta una base más antigua que su complemento de control; sigue en ejecución. " +
			"Reinícialo una vez desde un terminal en su equipo con pi-roam restart.",
		policyRefuses: (problems: string) =>
			`No se ha reiniciado: la política del dispositivo tiene un problema que el arranque rechazaría, así que sigue en ejecución.\n${problems}`,
		cardApplying: "Aplicando cambios de complementos",
		cardApplied: "Cambios de complementos aplicados",
		cardApplyFailed: "Error al aplicar",
		cardApplies: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Cambios" : "cambios"} de complementos aplicados`
				: `${place === "first" ? "Cambios" : "cambios"} de complementos aplicados ${formatNumber(count)} veces`,
		cardRestarting: "Reiniciando el servidor",
		cardRestarted: "Servidor reiniciado",
		cardRestartFailed: "Error al reiniciar",
		cardRestarts: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Servidor" : "servidor"} reiniciado`
				: `${place === "first" ? "Servidor" : "servidor"} reiniciado ${formatNumber(count)} veces`,
		cardConfigReading: "Leyendo la configuración",
		cardConfigRead: "Configuración leída",
		cardConfigFailed: "Error al leer la configuración",
		cardConfigReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Configuración" : "configuración"} leída`
				: `${place === "first" ? "Configuración" : "configuración"} leída ${formatNumber(count)} veces`,
		cardListing: "Listando los complementos",
		cardListed: "Complementos listados",
		cardListFailed: "Error al listar los complementos",
		cardLists: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Complementos" : "complementos"} listados`
				: `${place === "first" ? "Complementos" : "complementos"} listados ${formatNumber(count)} veces`,
		cardErrorsReading: "Leyendo los errores de la página",
		cardErrorsRead: "Errores de la página leídos",
		cardErrorsFailed: "Error al leer los errores de la página",
		cardErrorsReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Errores" : "errores"} de la página leídos`
				: `${place === "first" ? "Errores" : "errores"} de la página leídos ${formatNumber(count)} veces`,
		cardTurningOn: (plugin: string) => `Activando ${plugin}`,
		cardTurningOnMany: (count: number) => `Activando ${formatNumber(count)} complementos`,
		cardTurningOff: (plugin: string) => `Desactivando ${plugin}`,
		cardTurningOffMany: (count: number) => `Desactivando ${formatNumber(count)} complementos`,
		cardTurnedOn: (plugin: string) => `${plugin} activado`,
		cardTurnedOnMany: (count: number) => `${formatNumber(count)} complementos activados`,
		cardTurnedOff: (plugin: string) => `${plugin} desactivado`,
		cardTurnedOffMany: (count: number) => `${formatNumber(count)} complementos desactivados`,
		cardSwitching: "Activando y desactivando complementos",
		cardSwitched: "Complementos activados y desactivados",
		cardSwitchFailed: "Error al activar o desactivar",
		cardSwitches: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Complementos" : "complementos"} activados y desactivados`
				: `${place === "first" ? "Complementos" : "complementos"} activados y desactivados ${formatNumber(count)} veces`,
		cardSourcesReading: "Leyendo las fuentes de complementos",
		cardSourcesRead: "Fuentes de complementos leídas",
		cardSourcesFailed: "Error al leer las fuentes de complementos",
		cardSourcesReads: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Fuentes" : "fuentes"} de complementos leídas`
				: `${place === "first" ? "Fuentes" : "fuentes"} de complementos leídas ${formatNumber(count)} veces`,
		cardChecking: "Buscando actualizaciones de complementos",
		cardChecked: "Actualizaciones de complementos buscadas",
		cardCheckFailed: "Error al buscar actualizaciones de complementos",
		cardChecks: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Actualizaciones" : "actualizaciones"} de complementos buscadas`
				: `${place === "first" ? "Actualizaciones" : "actualizaciones"} de complementos buscadas ${formatNumber(count)} veces`,
		cardInstalling: "Instalando un complemento",
		cardInstalled: "Complemento instalado",
		cardInstallFailed: "Error al instalar",
		cardInstalls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Complemento" : "complemento"} instalado`
				: `${place === "first" ? "Complementos" : "complementos"} instalados ${formatNumber(count)} veces`,
		cardRemoving: "Quitando una fuente de complementos",
		cardRemoved: "Fuente de complementos quitada",
		cardRemoveFailed: "Error al quitar",
		cardRemovals: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Fuente" : "fuente"} de complementos quitada`
				: `${place === "first" ? "Fuentes" : "fuentes"} de complementos quitadas ${formatNumber(count)} veces`,
		cardUpdating: "Actualizando complementos",
		cardUpdated: "Complementos actualizados",
		cardUpdateFailed: "Error al actualizar",
		cardUpdates: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Complementos" : "complementos"} actualizados`
				: `${place === "first" ? "Complementos" : "complementos"} actualizados ${formatNumber(count)} veces`,
		cardRetrying: "Reintentando una fuente de complementos",
		cardRetried: "Fuente de complementos reintentada",
		cardRetryFailed: "Error al reintentar",
		cardRetries: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Fuente" : "fuente"} de complementos reintentada`
				: `${place === "first" ? "Fuentes" : "fuentes"} de complementos reintentadas ${formatNumber(count)} veces`,
		cardInstallingSource: (source: string) => `Instalando ${source}`,
		cardInstalledSource: (source: string) => `${source} instalado`,
		cardRemovingSource: (source: string) => `Quitando ${source}`,
		cardRemovedSource: (source: string) => `${source} quitado`,
		cardUpdatingSource: (source: string) => `Actualizando ${source}`,
		cardUpdatedSource: (source: string) => `${source} actualizado`,
		cardRetryingSource: (source: string) => `Reintentando ${source}`,
		cardRetriedSource: (source: string) => `${source} reintentado`,
		cardMaking: "Creando un complemento nuevo",
		cardMade: "Complemento nuevo creado",
		cardMakeFailed: "Error al crear el complemento",
		cardMakes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Complemento" : "complemento"} nuevo creado`
				: `${formatNumber(count)} complementos nuevos creados`,
		itemPluginChanges: "Cambios de complementos",
		itemServer: "El servidor",
		itemApplied: "Aplicado",
		itemRestarted: "Reiniciado",
		itemOn: "Activado",
		itemOff: "Desactivado",
		itemInstalled: "Instalado",
		itemRemoved: "Quitado",
		itemUpdated: "Actualizado",
		itemRetried: "Reintentado",
		itemAllSources: "Todas las fuentes de complementos",
		itemSource: "Una fuente de complementos",
		itemWorking: "En curso",
		itemFailed: "Con errores",
		itemPlugins: "Complementos",
		itemOpenPlugins: "Abrir Complementos",
		toolsTitle: "Herramientas de complementos",
		toolsNote:
			"Los agentes pueden cambiar lo que se ejecuta en este Pi. Estas herramientas requieren el permiso «Trabajar aquí» en Este dispositivo.",
		toolsHidden:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de complementos.",
		groupRuntime: "Servidor y diagnóstico",
		groupPlugins: "Complementos instalados",
		groupSources: "Fuentes y actualizaciones",
		toolApply: "Aplicar cambios de complementos",
		toolApplyLine: "Carga los complementos modificados en el servidor y en cada sesión.",
		toolRestart: "Reiniciar el servidor",
		toolRestartLine: "Pausa brevemente el trabajo en todas las sesiones.",
		toolConfig: "Leer la configuración",
		toolErrors: "Leer los errores de la página",
		toolErrorsLine: "Incluye quién ha notificado cada error.",
		toolList: "Listar complementos",
		toolSwitch: "Activar y desactivar complementos",
		toolSources: "Listar fuentes de complementos",
		toolCheckUpdates: "Buscar actualizaciones",
		toolInstall: "Instalar complementos",
		toolInstallLine: "Su código de servidor se ejecuta con acceso a todo Pi.",
		toolRemove: "Quitar fuentes de complementos",
		toolRemoveLine: "Detiene los complementos, pero conserva sus datos.",
		toolUpdate: "Actualizar complementos",
		toolRetry: "Reintentar una instalación fallida",
		toolNew: "Crear un complemento",
		toolNewLine: "En una carpeta nueva del equipo del servidor.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
