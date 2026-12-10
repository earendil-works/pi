// The mentions plugin's texts people see: its groups' headings in the suggestions, and what a person's or an agent's
// chip says of whom it names, and where a thing in the list comes from.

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
	},
});
