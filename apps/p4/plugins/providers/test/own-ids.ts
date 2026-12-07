// The providers plugin's own ids as its tests write them (`ids` of `/v1/testing` makes p4's; these are the plugin's):
// the one place a providers test makes a model's, a pi-ai provider's, an attempt's, a flow's, a question's, a credential
// write's or the device's id from a literal. Types only: each returns its argument.

import type { DeviceId, OperationId } from "../contract.server.ts";
import type { AttemptId, FlowName, ModelId, PromptId, ProviderTypeId } from "../contract.ts";

/** The plugin's ids a test writes as literals, each typed as the code's own. */
export const own = {
	/** A model's id within its provider. */
	model: (id: string) => id as ModelId,
	/** A pi-ai provider's id. */
	providerType: (id: string) => id as ProviderTypeId,
	/** A sign-in attempt's id. */
	attempt: (id: string) => id as AttemptId,
	/** A sign-in flow's name. */
	flow: (name: string) => name as FlowName,
	/** A sign-in question's id. */
	prompt: (id: string) => id as PromptId,
	/** A credential write's id. */
	operation: (id: string) => id as OperationId,
	/** This Pi's device id. */
	device: (id: string) => id as DeviceId,
} as const;
