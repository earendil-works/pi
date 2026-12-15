// The mentions plugin's texts people see.

import { mentionsPlugin } from "./plugin.ts";

/** The mentions plugin's texts, by key. */
export const messages = mentionsPlugin.messages({
	en: {
		plugin: "Mentions",
		peopleAndAgents: "People and agents",
		thingsHere: "Things here",
		thingFrom: (kind: string, place: string) => `${kind} · from ${place}`,
		partyPerson: "person",
		partyAgent: "agent",
		mentionedPerson: (name: string) => `${name} · person`,
		mentionedAgent: (name: string) => `${name} · agent`,
		workspaces: "Workspaces",
		workspaceMention: "workspace",
	},
});
