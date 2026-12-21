// French catalog for pi.mentions.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/mentions";

export const catalog = {
	namespace: "pi.mentions",
	locale: "fr",
	messages: {
		peopleAndAgents: "Personnes et agents",
		thingsHere: "Éléments ici",
		thingFrom: (kind: string, place: string) => `${kind} · de ${place}`,
		partyPerson: "personne",
		partyAgent: "agent",
		mentionedPerson: (name: string) => `${name} · personne`,
		mentionedAgent: (name: string) => `${name} · agent`,
		workspaces: "Espaces de travail",
		workspaceMention: "espace de travail",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
