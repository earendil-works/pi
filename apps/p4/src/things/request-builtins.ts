// The Role and Make declarations used by both the store and their page forms.

import { KindName, obj, type Static, str, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";
import { RequestValue, ThingRequestTarget } from "./request-contract.ts";
import { THING_REQUEST_SHORT } from "./request-thing-input.ts";
import { admin, Rung, viewer } from "./rungs.ts";
import { NAME_MAX } from "./workspace.ts";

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

const Choice = { kind: KindName, name: str({ min: 1, max: NAME_MAX }) };

/** A completion carries Make input, but the request only records the choice, not potentially secret input. */
export const ThingRequestAnswer = obj({ ...Choice, input: RequestValue });
export type ThingRequestAnswer = Static<typeof ThingRequestAnswer>;

/** The store freezes the target category when it accepts the worker's kind or interface name. */
export const ThingRequestForm = thingsPlugin.request(THING_REQUEST_SHORT, {
	version: 1,
	input: ThingRequestTarget,
	answer: obj(Choice),
	workerRaise: true,
	describe: ({ kind }) => `Make ${kind}`,
	// The fixed electorate and the current right to answer both come from Make, not a single rung.
	answeredBy: { atLeast: viewer },
});
