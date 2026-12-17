// Addresses inside the session's Settings side tab.

import { checkValue, type KindName, type ThingId } from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { ForwardId } from "@earendil-works/p4/v1/ports";
import type { RouteShape } from "@earendil-works/p4/v1/web";
import type { ModelProviderSection } from "@earendil-works/p4/v1/web/providers";
import { KNOWLEDGE_KINDS, type KnowledgePage } from "./loadout-knowledge-route.ts";

const MAKE_SCOPES = ["things", "providers", "port-forwards", "subagents"] as const;
type MakeScope = (typeof MAKE_SCOPES)[number];
const PROVIDER_SECTIONS = ["models", "account", "advanced"] as const satisfies readonly ModelProviderSection[];

const DETAILS = [
	"coding-tools",
	"mcp",
	"model",
	"providers",
	"subagents",
	"location",
	"port-forwards",
	"things",
	"share",
	"manage",
] as const;

/** A page within session Settings, with identifiers checked again by the page's holds. */
export type LoadoutPage =
	| { readonly kind: "overview" | "mcp-new" | "mcp-files" | "disabled" | (typeof DETAILS)[number] }
	| { readonly kind: "mcp-server" | "mcp-tools" | "provider" | "thing"; readonly thing: ThingId }
	| { readonly kind: "provider-section"; readonly thing: ThingId; readonly section: ModelProviderSection }
	| { readonly kind: "port-forward"; readonly machine: MachineId; readonly forward: ForwardId }
	| { readonly kind: "make"; readonly scope: MakeScope; readonly group?: KindName; readonly chosen?: KindName }
	| KnowledgePage;

/** Parses the pane's piece after the Settings side tab's token. */
export const loadoutRoute: RouteShape<LoadoutPage> = {
	parse: (piece) => {
		const value = pageAt(piece);
		return value === undefined ? undefined : { value, inner: [] };
	},
	format: (value) => {
		switch (value.kind) {
			case "overview":
				return [];
			case "mcp-new":
				return ["mcp", "new"];
			case "mcp-files":
				return ["mcp", "files"];
			case "mcp-server":
				return ["mcp", "server", value.thing];
			case "mcp-tools":
				return ["mcp", "server", value.thing, "tools"];
			case "provider":
				return ["providers", value.thing];
			case "provider-section":
				return ["providers", value.thing, value.section];
			case "port-forward":
				return ["port-forwards", value.machine, value.forward];
			case "thing":
				return ["things", "thing", value.thing];
			case "disabled":
				return ["things", "disabled"];
			case "knowledge-thing":
				return [value.category, "thing", value.thing];
			case "knowledge-make":
				return value.overrides === undefined
					? [value.category, "new"]
					: [value.category, "override", value.overrides];
			case "make":
				return [
					value.scope,
					"new",
					...(value.group === undefined ? [] : ["group", value.group]),
					...(value.chosen === undefined ? [] : ["kind", value.chosen]),
				];
			default:
				return [value.kind];
		}
	},
};

function pageAt(piece: readonly string[]): LoadoutPage | undefined {
	if (piece.length === 0) return { kind: "overview" };
	const [first, action, id] = piece;
	const category = KNOWLEDGE_KINDS.find((kind) => kind === first);
	if (piece.length === 1) {
		const kind = DETAILS.find((kind) => kind === first) ?? category;
		return kind === undefined ? undefined : { kind };
	}
	if (category !== undefined) {
		if (piece.length === 2 && action === "new") return { kind: "knowledge-make", category };
		if (piece.length === 3 && id) {
			if (action === "thing") return { kind: "knowledge-thing", category, thing: id as ThingId };
			if (action === "override") return { kind: "knowledge-make", category, overrides: id as ThingId };
		}
		return undefined;
	}
	const scope = MAKE_SCOPES.find((kind) => kind === first);
	if (scope !== undefined && action === "new") return makePage(scope, piece.slice(2));
	if (piece.length === 2) {
		if (first === "mcp" && action === "new") return { kind: "mcp-new" };
		if (first === "mcp" && action === "files") return { kind: "mcp-files" };
		if (first === "things" && action === "disabled") return { kind: "disabled" };
		if (first === "providers" && action) return { kind: "provider", thing: action as ThingId };
	}
	if (first === "mcp" && action === "server" && id && piece.length === 4 && piece[3] === "tools") {
		return { kind: "mcp-tools", thing: id as ThingId };
	}
	if (piece.length !== 3 || !id || !action) return undefined;
	const providerSection = PROVIDER_SECTIONS.find((section) => section === id);
	if (first === "providers" && providerSection !== undefined) {
		return { kind: "provider-section", thing: action as ThingId, section: providerSection };
	}
	if (first === "mcp" && action === "server") return { kind: "mcp-server", thing: id as ThingId };
	if (first === "things" && action === "thing") return { kind: "thing", thing: id as ThingId };
	if (
		first === "port-forwards" &&
		checkValue(MachineId, action) === undefined &&
		checkValue(ForwardId, id) === undefined
	) {
		return { kind: "port-forward", machine: action as MachineId, forward: id as ForwardId };
	}
	return undefined;
}

function makePage(scope: MakeScope, piece: readonly string[]): LoadoutPage | undefined {
	const [step, name, next, chosen] = piece;
	if (piece.length === 0) return { kind: "make", scope };
	if (piece.length === 2 && name) {
		if (step === "group") return { kind: "make", scope, group: name as KindName };
		if (step === "kind") return { kind: "make", scope, chosen: name as KindName };
	}
	if (piece.length === 4 && step === "group" && name && next === "kind" && chosen) {
		return { kind: "make", scope, group: name as KindName, chosen: chosen as KindName };
	}
	return undefined;
}
