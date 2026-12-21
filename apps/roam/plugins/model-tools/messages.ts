// The model tools plugin's texts people see.

import { modelToolsPlugin } from "./plugin.ts";

/** The model tools plugin's texts, by key. */
export const messages = modelToolsPlugin.messages({
	en: {
		kindTitle: "Model tools",
		// What hiding the model tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no model tools.",
		tickRead: "See which tools are on",
		tickUse: "Use the tools switched on",
		tickEdit: "Switch tools on and off",
		toolsNote: "Agents use the image and classifier models available from your model providers.",
		toolClassifiers: "Classify text and images",
		toolClassifiersLine: "Returns a label, a score or a yes-or-no answer.",
		toolImages: "Generate images",
		toolImagesLine: "Saves generated images on the session's machine.",
		// The tools' cards: a call's line while it runs and after, with the model it calls, or the type of models it lists
		// (`image`, `classifier`: words of their own each); a call whose arguments name none has words of its own.
		cardClassifying: (model: string) => `Classifying with ${model}`,
		cardClassified: (model: string) => `Classified with ${model}`,
		cardClassifyingNothing: "Classifying",
		cardClassifiedNothing: "Classified",
		cardGenerating: (model: string) => `Generating images with ${model}`,
		cardGenerated: (model: string) => `Generated images with ${model}`,
		cardGeneratingNothing: "Generating images",
		cardGeneratedNothing: "Generated images",
		itemGenerated: "Generated",
		cardListingImage: "Listing image models",
		cardListedImage: "Listed image models",
		cardListingClassifier: "Listing classifier models",
		cardListedClassifier: "Listed classifier models",
		cardListingNothing: "Listing models",
		cardListedNothing: "Listed models",
	},
});
