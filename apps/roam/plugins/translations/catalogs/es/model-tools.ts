// Spanish catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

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
		cardListingImage: "Listando modelos de imagen",
		cardListingClassifier: "Listando modelos de clasificación",
		cardListingNothing: "Listando modelos",
		cardListedImage: "Modelos de imagen listados",
		cardListedClassifier: "Modelos de clasificación listados",
		cardListedNothing: "Modelos listados",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
