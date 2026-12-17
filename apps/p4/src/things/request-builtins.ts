// The Role and Make declarations used by both the store and their page forms.

import { KindName, obj, opt, type Static, str, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";
import { RequestValue, ThingRequestTargetFields } from "./request-contract.ts";
import { MakeName, THING_REQUEST_SHORT, ThingRequest } from "./request-thing-input.ts";
import { admin, Rung, viewer } from "./rungs.ts";

/** A Role request needs a reason so the responder can judge the grant. */
export const RoleRequestWhy = str({ min: 1, max: 500 });

const Input = obj({ role: Rung });
export const RoleRequestAnswer = obj({ workspace: WorkspaceId, role: Rung });
export type RoleRequestAnswer = Static<typeof RoleRequestAnswer>;

/** A role ask closes on the first answer or decline, with the ordinary seven-day lifetime. */
export const AskRole = thingsPlugin.request("role", {
	version: 1,
	input: Input,
	answer: RoleRequestAnswer,
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	describe: ({ role }) => `Role for an agent: ${role}`,
});

const ChoiceFields = { kind: KindName, name: MakeName };
const Choice = obj(ChoiceFields);
const MakeInput = obj({ ...ThingRequestTargetFields, prefill: opt(ThingRequest.prefill) });

/** A completion carries Make input. The stored answer keeps only the chosen kind and name. */
export const ThingRequestAnswer = obj({ ...ChoiceFields, input: RequestValue });
export type ThingRequestAnswer = Static<typeof ThingRequestAnswer>;

/** The store freezes the target category when it accepts the worker's kind or interface name. */
export const ThingRequestForm = thingsPlugin.request(THING_REQUEST_SHORT, {
	version: 2,
	input: MakeInput,
	answer: Choice,
	// Version 1 has no suggestions. Its target and chosen answer already fit the current schemas.
	migrate: { input: (old) => old as Static<typeof MakeInput>, answer: (old) => old as Static<typeof Choice> },
	workerRaise: true,
	describe: ({ kind }) => `Make ${kind}`,
	// The fixed electorate and the current right to answer both come from Make, not a single rung.
	answeredBy: { atLeast: viewer },
});
