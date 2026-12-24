// Request types with each shape of answer (test code, `test/plugins/request-types/server.ts` registers them): the default
// form's choices, a type everyone answers, one with a form of the test's own, one no page has a form for, and one that
// expires at once. A test's page facet adds the forms it draws (`requestForm`); a test raises them (`test/requests.node.ts`).

import {
	bool,
	everyone,
	lit,
	obj,
	oneOf,
	participant,
	plugin,
	type RequestType,
	str,
} from "@earendil-works/pi-roam/v1";

const types = plugin("roam-test-request-types");

/** What every type here has: whoever may answer, and that a session's worker may ask it. */
const common = { version: 1, answeredBy: { atLeast: participant }, workerRaise: true } as const;
const about = { ...common, input: obj({ about: str() }), describe: ({ about }: { readonly about: string }) => about };

/** One choice alone, with nothing to say: Allow. */
export const Allow = types.request("allow", { ...about, answer: obj({}) });
/** Yes or No. */
export const Accept = types.request("accept", { ...about, answer: obj({ accepted: bool() }) });
/** Yes alone. */
export const Agree = types.request("agree", { ...about, answer: obj({ accepted: lit(true) }) });
/** Named choices, one of them twice. */
export const Soon = types.request("soon", { ...about, answer: obj({ decision: oneOf("Later", "Now", "Now") }) });
/** A choice worded as the form's own Decline. */
export const Worded = types.request("worded", { ...about, answer: obj({ decision: oneOf("Decline", "Later") }) });
/** A number and a text that read alike. */
export const Numbered = types.request("numbered", { ...about, answer: obj({ decision: oneOf(1, "1") }) });
/** A vote: settled once everyone answered. */
export const Vote = types.request("vote", { ...about, answer: obj({ accepted: bool() }), resolve: everyone() });
/** A review of a file by everyone, in a form of its own. */
export const FileReview = types.request("file-review", {
	...common,
	input: obj({ file: str() }),
	answer: obj({ allow: bool() }),
	resolve: everyone(),
	describe: () => "Review edit",
	waiting: "Waiting for review",
});
/** A type no page has a form for. */
export const Formless = types.request("formless", { ...about, answer: obj({}) });
/** A type only a session's agents may ask. */
export const AgentsOnly = types.request("agents-only", {
	...about,
	answer: obj({ accepted: bool() }),
	raisedBy: "agents",
});
/** A type that expires a moment after it was asked. */
export const Brief = types.request("brief", { ...about, answer: obj({}), lasts: 1_000 });

/** All of them. */
export const REQUEST_TYPES: readonly RequestType[] = [
	Allow,
	Accept,
	Agree,
	Soon,
	Worded,
	Numbered,
	Vote,
	FileReview,
	Formless,
	AgentsOnly,
	Brief,
];
