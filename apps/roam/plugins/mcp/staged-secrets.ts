// The secrets of people's own OAuth clients typed in a make form, on the server: staged in memory under a one-time
// handle until the make takes them (`McpStagedSecrets`, and `McpSecretStaging`, the page's way to it), as a make's
// input is never a secret. Only the person who staged one may use its handle; one left alone is dropped after a while,
// and every one when the object ends.

import { randomBytes } from "node:crypto";
import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	str,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import { McpClientSecret, McpServerKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { McpSecretStaging } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";

/** The secrets staged for makes under way (see the file's head). Server code of this plugin only. */
export const McpStagedSecrets = mcpPlugin.local("staged-secrets", {
	version: 1,
	params: {},
	members: {
		/** Stages `secret` for `person`'s `form`, replacing the one it staged before: its handle. */
		stage: method(obj({ person: PersonId, form: str(), secret: McpClientSecret }), str()),
		/** `person`'s secret under `handle`, taken; refused when it is gone or another's. */
		take: method(obj({ person: PersonId, handle: str() }), McpClientSecret),
	},
});

/** A staged secret: the form it is for, its handle, and the timer that drops it. */
type Staged = {
	readonly form: string;
	readonly handle: string;
	readonly secret: string;
	readonly timer: ReturnType<typeof setTimeout>;
};

/** How many forms of one person may have a secret waiting: the oldest goes past it. */
const MAX_STAGED = 5;

/** How long a staged secret waits for its make. */
const KEPT_MS = 15 * 60_000;

/** Serves `McpStagedSecrets` and `McpSecretStaging` on `host`. */
export function serveStagedSecrets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpStagedSecrets, (_params, self) => {
		/** Each person's staged secrets, the oldest first. */
		const byPerson = new Map<PersonId, readonly Staged[]>();
		/** Keeps of `person`'s secrets those `kept` says, letting the others go. */
		const keep = (person: PersonId, kept: (staged: Staged) => boolean) => {
			const next: Staged[] = [];
			for (const staged of byPerson.get(person) ?? []) {
				if (kept(staged)) next.push(staged);
				else clearTimeout(staged.timer);
			}
			if (next.length === 0) byPerson.delete(person);
			else byPerson.set(person, next);
		};
		self.open(
			async () => {},
			() => {
				for (const person of [...byPerson.keys()]) keep(person, () => false);
			},
		);
		return {
			stage: async ({ person, form, secret }) => {
				keep(person, (staged) => staged.form !== form);
				const waiting = byPerson.get(person) ?? [];
				const oldest = waiting.length < MAX_STAGED ? undefined : waiting[0];
				if (oldest !== undefined) keep(person, (staged) => staged !== oldest);
				const handle = randomBytes(16).toString("hex");
				const timer = setTimeout(() => keep(person, (staged) => staged.handle !== handle), KEPT_MS);
				timer.unref();
				byPerson.set(person, [...(byPerson.get(person) ?? []), { form, handle, secret, timer }]);
				return handle;
			},
			take: async ({ person, handle }) => {
				const found = byPerson.get(person)?.find((staged) => staged.handle === handle);
				if (found === undefined) throw staleSecret();
				keep(person, (staged) => staged !== found);
				return found.secret;
			},
		};
	});
	host.serve(
		McpSecretStaging,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person (`admitMaker`): the principal is one.
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const staged = self.get(McpStagedSecrets, {});
			return { stage: ({ form, secret }, ctx) => staged.stage({ person, form, secret }, ctx) };
		},
		{ admit: admitMaker },
	);
}

/** The refusal of a handle no secret of the caller waits under (used, dropped, another person's, or no person's). */
export function staleSecret(): Error {
	return invalid("args", "mcp: no such staged client secret", { message: messages.message("staleClientSecret") });
}

const MAKER: Admission<Record<never, never>> = allow({});
const NOT_A_MAKER: Admission<never> = deny("mcp: may not make MCP servers here");

/** `McpSecretStaging`'s admission, live: a person whose answer on `workspace` offers MCP servers to make. */
function admitMaker(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_MAKER);
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `workspace` is the caller's text: an inherited property of the answers object is no answer.
		const makes = Object.hasOwn(answers, workspace) ? answers[workspace]?.makes : undefined;
		return makes?.includes(McpServerKind.name) === true ? MAKER : NOT_A_MAKER;
	});
}
