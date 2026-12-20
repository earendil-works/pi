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
		toolImagesLine: "Saves generated images on the session’s machine.",
		// The tools' cards: a call's verb while it runs and after.
		cardClassifying: "Classifying",
		cardClassified: "Classified",
		cardGenerating: "Generating images",
		cardGenerated: "Generated images",
		itemGenerated: "Generated",
		cardListing: "Listing models",
		cardListed: "Listed models",
	},
});
