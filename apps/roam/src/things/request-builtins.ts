// The built-in request declarations the store and their page forms share: an agents' elevation, a Make, and the Role
// ask it replaced (kept declared so its old rows read: none is raised any more, the store's open closed the open ones).

import { EpochMs, int, KindName, obj, opt, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";
import { RequestValue, ThingRequestTargetFields } from "./request-contract.ts";
import { MakeName, THING_REQUEST_SHORT, ThingRequest } from "./request-thing-input.ts";
import { admin, Rung, viewer } from "./rungs.ts";

/** A Role request needs a reason so the responder can judge the grant. */
export const RoleRequestWhy = str({ min: 1, max: 500 });

/** An elevation ask needs a reason so the approving person can judge it. */
export const ElevationWhy = str({ min: 1, max: 500 });

/**
 * An elevation's answer: where it holds (the asked workspace, or one between it and the asking session) and until when
 * (`NO_TIME`: until taken back).
 */
export const ElevationAnswer = obj({ workspace: WorkspaceId, until: EpochMs });
export type ElevationAnswer = Static<typeof ElevationAnswer>;

/**
 * An elevation ask's input, which the store writes (the agents' own is ignored): whether it renews one, with the
 * session's last approved one's place and how long it was given for (`lasted` ms; 0: until taken back), however long
 * ago, so the form says so and starts from those choices; the place only for a reader holding Share there (its
 * settlement shows it to them alone).
 */
export const ElevationInput = obj({ renewal: opt(obj({ lasted: int({ min: 0 }), workspace: opt(WorkspaceId) })) });
export type ElevationInput = Static<typeof ElevationInput>;

/**
 * A session's agents ask for Admin at a workspace (target §11, "Elevations"), answered by an Admin there who holds Share
 * where they grant it; closes on the first answer or decline, with the ordinary seven-day lifetime.
 */
export const AskElevation = thingsPlugin.request("elevation", {
	version: 1,
	input: ElevationInput,
	answer: ElevationAnswer,
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	describe: () => "Admin for an agent",
});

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
