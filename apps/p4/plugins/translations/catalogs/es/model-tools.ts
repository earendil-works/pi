// Spanish catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de modelos",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de modelos.",
		tickRead: "Ver qué herramientas están activadas",
		tickUse: "Usar las herramientas activadas",
		tickEdit: "Activar y desactivar herramientas",
		toolsNote: "Los agentes usan los modelos de imagen y de clasificación disponibles en tus proveedores de modelos.",
		toolClassifiers: "Clasificar texto e imágenes",
		toolClassifiersLine: "Devuelve una etiqueta, una puntuación o una respuesta de sí o no.",
		toolImages: "Generar imágenes",
		toolImagesLine: "Guarda las imágenes generadas en el equipo de la sesión.",
		cardClassifying: (model: string) => `Clasificando con ${model}`,
		cardClassifyingNothing: "Clasificando",
		cardClassified: (model: string) => `Clasificado con ${model}`,
		cardClassifiedNothing: "Clasificado",
		cardGenerating: (model: string) => `Generando imágenes con ${model}`,
		cardGeneratingNothing: "Generando imágenes",
		cardGenerated: (model: string) => `Imágenes generadas con ${model}`,
		cardGeneratedNothing: "Imágenes generadas",
		itemGenerated: "Generada",
		cardListing: (type: string) => `Listando modelos de tipo ${type}`,
		cardListingNothing: "Listando modelos",
		cardListed: (type: string) => `Modelos de tipo ${type} listados`,
		cardListedNothing: "Modelos listados",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
