// German catalog for pi.mentions.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/mentions";

export const catalog = {
	namespace: "pi.mentions",
	locale: "de",
	messages: {
		peopleAndAgents: "Personen und Agenten",
		thingsHere: "Dinge hier",
		thingFrom: (kind: string, place: string) => `${kind} · aus ${place}`,
		partyPerson: "Person",
		partyAgent: "Agent",
		mentionedPerson: (name: string) => `${name} · Person`,
		mentionedAgent: (name: string) => `${name} · Agent`,
		workspaces: "Arbeitsbereiche",
		workspaceMention: "Arbeitsbereich",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
