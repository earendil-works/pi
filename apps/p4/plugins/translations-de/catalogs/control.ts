// German catalog for pi.control.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/control";

export const catalog = {
	namespace: "pi.control",
	locale: "de",
	messages: {
		noWork:
			"Zum Anwenden von Änderungen und Neustarten benötigen die Agenten dieser Sitzung das Recht, auf diesem Gerät zu arbeiten.",
		notStartable: (problems: string) =>
			`Nicht neu gestartet: Der Server würde mit dem Checkout in seinem jetzigen Zustand nicht starten, daher läuft er weiter.\n${problems}`,
		policyRefuses: (problems: string) =>
			`Nicht neu gestartet: Die Geräterichtlinie hat ein Problem, das der Start verweigern würde, daher läuft er weiter.\n${problems}`,
		cardApplying: "Plugin-Änderungen werden angewendet",
		cardApplied: "Plugin-Änderungen angewendet",
		cardApplyFailed: "Anwenden fehlgeschlagen",
		cardApplies: (count: number) =>
			count === 1 ? "Plugin-Änderungen angewendet" : `Plugin-Änderungen ${count}-mal angewendet`,
		cardRestarting: "Server wird neu gestartet",
		cardRestarted: "Server neu gestartet",
		cardRestartFailed: "Neustart fehlgeschlagen",
		cardRestarts: (count: number) => (count === 1 ? "Server neu gestartet" : `Server ${count}-mal neu gestartet`),
		cardConfigReading: "Konfiguration wird gelesen",
		cardConfigRead: "Konfiguration gelesen",
		cardConfigFailed: "Lesen der Konfiguration fehlgeschlagen",
		cardConfigReads: (count: number) =>
			count === 1 ? "Konfiguration gelesen" : `Konfiguration ${count}-mal gelesen`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
