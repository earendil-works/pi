// Spanish catalog for pi.mentions.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/mentions";

export const catalog = {
	namespace: "pi.mentions",
	locale: "es",
	messages: {
		peopleAndAgents: "Personas y agentes",
		thingsHere: "Elementos de aquí",
		thingFrom: (kind: string, place: string) => `${kind} · de ${place}`,
		partyPerson: "persona",
		partyAgent: "agente",
		mentionedPerson: (name: string) => `${name} · persona`,
		mentionedAgent: (name: string) => `${name} · agente`,
		workspaces: "Espacios de trabajo",
		workspaceMention: "espacio de trabajo",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
