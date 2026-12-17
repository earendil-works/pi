// The addresses of the prompt settings shared by Global and Session Settings.

import type { ThingId } from "@earendil-works/p4/v1";

export const KNOWLEDGE_KINDS = ["instructions", "agents-files", "skills", "templates"] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

export type KnowledgePage =
	| { readonly kind: KnowledgeKind }
	| { readonly kind: "knowledge-thing"; readonly category: KnowledgeKind; readonly thing: ThingId }
	| { readonly kind: "knowledge-make"; readonly category: KnowledgeKind; readonly overrides?: ThingId };
