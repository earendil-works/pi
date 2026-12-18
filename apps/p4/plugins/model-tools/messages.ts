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
		toolsNote: "Agents generate images and classify text and images, with the models your model providers offer.",
		toolClassifiers: "Classify",
		toolClassifiersLine: "Answers questions about text and images with a classifier model.",
		toolImages: "Generate images",
		toolImagesLine: "Writes the images an image model makes to the session's machine.",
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
