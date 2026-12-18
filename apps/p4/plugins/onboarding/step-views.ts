// Which component draws each step's control (`STEP_VIEWS`), and the box the shell composes beside the card (Global's
// box, `GlobalBox`, holding the session's frame and its project's, `SessionMap`): the one place the shell meets the
// step views, each in a file of its own under `steps/` (T-B: the Global steps and the box; T-C: the session steps and
// the session's frame).

import type { ComponentType } from "react";
import type { StepProps } from "./step-props.ts";
import { AgentStep } from "./steps/agent.tsx";
import { AnywhereStep } from "./steps/anywhere.tsx";
import { DefaultsStep } from "./steps/defaults.tsx";
import { InstructionsStep } from "./steps/instructions.tsx";
import { LogoStep } from "./steps/logo.tsx";
import { MachineStep } from "./steps/machine.tsx";
import { MakeStep } from "./steps/make.tsx";
import { PlacesStep } from "./steps/places.tsx";
import { PluginsStep } from "./steps/plugins.tsx";
import { ProjectStep } from "./steps/project.tsx";
import { ProviderStep } from "./steps/provider.tsx";
import { SessionStep } from "./steps/session.tsx";
import { ShareStep } from "./steps/share.tsx";
import { AgentsStep, SkillsStep, ToolsStep } from "./steps/switches.tsx";
import { ThingsStep } from "./steps/things.tsx";
import type { TourStep } from "./steps.ts";

export { SessionMap } from "./session-frame.tsx";
export { GlobalBox } from "./strip.tsx";

/** Which component draws each step's control. */
export type StepViews = { readonly [S in TourStep]: ComponentType<StepProps> };

/** Each step's control, drawn in the card under its sentence and caption. */
export const STEP_VIEWS: StepViews = {
	logo: LogoStep,
	things: ThingsStep,
	provider: ProviderStep,
	machine: MachineStep,
	defaults: DefaultsStep,
	tools: ToolsStep,
	agents: AgentsStep,
	skills: SkillsStep,
	places: PlacesStep,
	session: SessionStep,
	agent: AgentStep,
	make: MakeStep,
	project: ProjectStep,
	share: ShareStep,
	anywhere: AnywhereStep,
	instructions: InstructionsStep,
	plugins: PluginsStep,
};
