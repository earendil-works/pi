// The page's request forms. A plugin contributes its type once for both the Inbox and the transcript.

import type {
	Context,
	FacetSelf,
	JsonValue,
	MessageData,
	Schema,
	SessionId,
	TableItem,
} from "@earendil-works/pi-roam/v1";
import type { ComponentType, ReactNode } from "react";
import { defineComponent } from "../api/v1/web/component-tokens.ts";
import { collect } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";
import type { RequestId, RequestView } from "./request-contract.ts";
import type { RequestType } from "./request-type.ts";
import type { useRequest } from "./use-request.ts";

/** The authorized fields of one request and the actions of its current recipient. */
export type RequestFormProps<I, A> = {
	readonly request: RequestId;
	readonly workspace: RequestView["workspace"];
	readonly place: string;
	readonly session?: NonNullable<RequestView["conversation"]>["session"];
	/** Open this same form in the full answering frame. */
	openSheet(): void;
	readonly input: I;
	readonly why: string;
	readonly asker: string;
	readonly mine: A | null | undefined;
	readonly progress: { readonly answered: number; readonly declined: number; readonly of: number };
	readonly compact: boolean;
	readonly status: "open" | NonNullable<RequestView["outcome"]>["kind"];
	readonly canAnswer: boolean;
	readonly pending: boolean;
	readonly failed: boolean;
	/** During a refresh only the person's own draft may stay visible. */
	readonly refreshing: boolean;
	readonly draft: A | undefined;
	setDraft(value: A): void;
	answer(value: A, ctx?: Context): Promise<void>;
	decline(why?: string, ctx?: Context): Promise<void>;
};

/** One of a default form's answers: its value, and its button's label (none: Allow; a boolean: Yes or No). */
export type Choice = { readonly value: JsonValue; readonly label: boolean | string | undefined };
export type ChoiceFormProps = RequestFormProps<JsonValue, JsonValue> & { readonly choices: readonly Choice[] };
export const ChoiceForm = defineComponent<ChoiceFormProps>("pi.things.choice-form");

export type RequestLocation = { readonly session: SessionId; readonly conversation: string; readonly entry?: string };
export const RequestCard = defineComponent<{ request?: RequestId; at: RequestLocation }>("pi.things.request-card");
export const RequestSheet = defineComponent<{
	state: ReturnType<typeof useRequest>;
	requester?: ReactNode;
	navigation?: ReactNode;
}>("pi.things.request-sheet");

type FormOptions<I> = {
	readonly icon?: ComponentType;
	readonly title?: MessageData;
	/** Inline text for the Inbox row, card and sheet when the description needs page-local names. */
	readonly description?: ComponentType<{ readonly input: I }>;
	/** Keep a draft field mounted while refreshing (the last read's words stay shown; its actions wait for a fresh read). */
	readonly keepDraft?: boolean;
};

type Registration = FormOptions<JsonValue> & {
	readonly type: RequestType;
	readonly Form?: ComponentType<RequestFormProps<JsonValue, JsonValue>>;
	readonly choices?: readonly Choice[];
};

export const RequestViews = thingsPlugin.registry<
	readonly Registration[],
	ReadonlyMap<string, TableItem<Registration>>
>("request-views", { version: 1 });

/** Register the same form for compact and full views. Omit Form for a simple choice or an acknowledgement. */
export function requestForm<I, A>(
	self: FacetSelf,
	type: RequestType<I, A>,
	Form?: ComponentType<RequestFormProps<NoInfer<I>, NoInfer<A>>>,
	options?: FormOptions<NoInfer<I>>,
): void {
	// The host checks input and answer with this registration's schemas before crossing the erased boundary.
	const entry: Registration = {
		...options,
		description: options?.description as Registration["description"],
		type,
		Form: Form as Registration["Form"],
		choices: Form === undefined ? choicesOf(type.answer) : undefined,
	};
	collect(self, RequestViews, [entry]);
}

/** Only closed answer objects with no fields or one required boolean or literal choice have a default UI. */
function choicesOf(answer: Schema): readonly Choice[] | undefined {
	if (answer.type !== "object" || answer.additionalProperties !== false || !answer.properties) return undefined;
	const fields = Object.entries(answer.properties);
	if (fields.length === 0) return [{ value: {}, label: undefined }];
	if (fields.length !== 1 || !Array.isArray(answer.required) || answer.required.length !== 1) return undefined;
	const [name, field] = fields[0]!;
	if (answer.required[0] !== name) return undefined;
	if (field.type === "boolean") {
		const options = typeof field.const === "boolean" ? [field.const] : [true, false];
		return options.map((label) => ({ value: { [name]: label }, label }));
	}
	if (!Array.isArray(field.anyOf) || field.anyOf.length === 0) return undefined;
	const values = new Set<string | number | boolean>();
	for (const item of field.anyOf) {
		const value = item.const;
		if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return undefined;
		values.add(value);
	}
	// A string and a number (or boolean) can have the same spelling. Quote strings in that case.
	const ambiguous = new Set(Array.from(values, String)).size !== values.size;
	return Array.from(values, (value) => ({
		value: { [name]: value },
		label: ambiguous ? JSON.stringify(value) : String(value),
	}));
}
