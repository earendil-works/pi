// The onboarding plugin's texts people see: its titles and the two paths.

import { onboardingPlugin } from "./plugin.ts";

/** The onboarding plugin's texts, by key. */
export const messages = onboardingPlugin.messages({
	en: {
		app: "Build an app",
		place: "App building",
		getStarted: "Get started",
		coding: "Code with Pi",
		codingWhy: "Code as usual, with a session that shows you around.",
		build: "Build an app",
		buildWhy: "Make an app to play with, step by step.",
		start: "Start",
		restart: "Restart onboarding",
	},
});
