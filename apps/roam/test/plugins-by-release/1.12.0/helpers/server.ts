// Written for 1.12.0 and never changed: server code that carries this release's helpers in its build, and calls them on
// whatever Pi Roam runs.
import { allow, constant, defineFacet, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { setSessionInbox } from "@earendil-works/pi-roam/v1/server/agent-to-agent";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import {
	checkMachine,
	MachineConnections,
	machineAnswer,
	machineAvailable,
	machineHome,
	machineScratch,
	placedLocation,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { placeAccess, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { piAiFlow, redactedAnswer } from "@earendil-works/pi-roam/v1/server/providers";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { Called, Reached } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(
		Reached,
		({ workspace, machine }, principal, { access }, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const caller = callerOfPrincipal(principal);
			return {
				access: constant(access),
				real: async ({ path }, ctx) => {
					const answer = await machineAnswer(things, workspace, machine, caller, ctx);
					const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
					if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
					const at = await reachMachine(things, keep.value, workspace, machine, ctx);
					const real = await reachablePath(at!, reach, workspace, path, ctx);
					if (reach.kind === "use") checkMachine(machine, caller, answer);
					return `${reach.kind} ${machineAvailable(caller, answer)} ${real}`;
				},
			};
		},
		{
			admit: (params, principal, self) =>
				self.derive([placeAccess(params, callerOfPrincipal(principal), self)], ([access]) =>
					access.kind === "none" ? deny(access.denial.text, access.denial.message) : allow({ access: access.kind }),
				),
		},
	);
	host.serve(Called, ({ session, machine }, _principal, self) => {
		const pi = self.registry(ServerRuntime);
		return {
		inbox: async (_args, ctx) => {
			const set = await pi.value.host.root((own) => setSessionInbox(session, "replies", own), ctx);
			return JSON.stringify(set);
		},
		defaults: async (_args, ctx) =>
			JSON.stringify(Object.keys(await pi.value.host.root((own) => nearestDefaults(session, own), ctx)).sort()),
		work: async (_args, ctx) => String(await pi.value.host.root((own) => agentsHoldWork(session, own), ctx)),
		folders: async ({ folder }, ctx) =>
			pi.value.host.root(async (own) => {
				const placed = await placedLocation(session, { machine, folder }, own);
				const scratch = await machineScratch(session, machine, "helpers", own);
				const home = await machineHome(session, machine, own);
				return `${placed.folder} ${scratch?.endsWith("helpers")} ${home !== null}`;
			}, ctx),
		device: async (_args, ctx) =>
			pi.value.host.root(async (own) => {
				let id = "";
				const flow = piAiFlow("acme.helpers.flow" as never, { oauth: "Sign in" } as never, async () =>
					({
						auth: {
							oauth: {
								login: async (_at: unknown, { getDeviceId }: { getDeviceId(): string }) => {
									id = getDeviceId();
									return { type: "oauth" };
								},
							},
						},
					}) as never,
				);
				await flow.run({ signal: new AbortController().signal } as never, { method: flow.methods[0]!.method } as never, own);
				return `${id.length} ${redactedAnswer("the key is abcdefgh", "abcdefgh")}`;
			}, ctx),
		};
	});
});
