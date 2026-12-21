// Japanese catalog for pi.mentions.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/mentions";

export const catalog = {
	namespace: "pi.mentions",
	locale: "ja",
	messages: {
		peopleAndAgents: "ユーザーとエージェント",
		thingsHere: "この場所のアイテム",
		thingFrom: (kind: string, place: string) => `${kind} · ${place}から`,
		partyPerson: "ユーザー",
		partyAgent: "エージェント",
		mentionedPerson: (name: string) => `${name} · ユーザー`,
		mentionedAgent: (name: string) => `${name} · エージェント`,
		workspaces: "ワークスペース",
		workspaceMention: "ワークスペース",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
