// The providers plugin's web facet (target §5, §7).

import { defineFacet, PREFERRED_PROVIDER_IDS, Translations } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { Components, componentOf, interfaceHeading, NeurologyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { compatibleMake } from "./compatible-make.tsx";
import { builtInKindOf, builtInModelProviders, CompatibleKind, ModelProvider } from "./contract.ts";
import {
	ModelChoices,
	ModelCommands,
	ModelPicker,
	ModelsRefreshedRow,
	ModelsRow,
	PromptCacheSettings,
	ProviderMark,
	ThinkingChoices,
} from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { ModelChoicesView, ModelCommandsView, modelCommands, ThinkingChoicesView } from "./model-commands.tsx";
import { modelMentionPage } from "./model-mention-web.ts";
import { ModelPickerView } from "./model-picker.tsx";
import {
	ModelProviderStatus,
	ModelsRefreshedRowView,
	ModelsRowView,
	modelProviderSettings,
	SETTINGS_READ,
	STATUS_READ,
} from "./model-provider-settings.tsx";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";
import { ProviderMarkView, providerIcon } from "./provider-marks.tsx";
import { signInMake } from "./sign-in-make.tsx";

export default defineFacet((_host, self) => {
	const preferred = new Map(PREFERRED_PROVIDER_IDS.map((id, rank) => [builtInKindOf(id)!.name, rank]));
	// A login is configuration: shared through its place, never on its own (no Share on its face, no invite to it).
	interfaceHeading(self, ModelProvider, {
		title: messages.message("modelProvider"),
		icon: NeurologyIcon,
		sortKey: ({ kind }) => preferred.get(kind) ?? PREFERRED_PROVIDER_IDS.length,
		face: { share: false },
	});
	for (const [at, Kind] of builtInModelProviders().entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, in its order.
		const { name, providerType } = BUILT_IN_PROVIDERS[at]!;
		const flow = flowOf(Kind);
		thingPage(self, Kind, {
			title: messages.message("providerText", name),
			icon: providerIcon(providerType),
			views: [],
			configuration: true,
			make: { component: signInMake(flow, name) },
			status: { component: ModelProviderStatus, read: STATUS_READ },
			settings: { component: modelProviderSettings(flow, false), read: SETTINGS_READ },
		});
	}
	// A compatible endpoint: made with its address, API and key; its configuration as the built-in kinds'.
	const compatibleFlow = flowOf(CompatibleKind);
	thingPage(self, CompatibleKind, {
		title: messages.message("compatibleName"),
		icon: NeurologyIcon,
		views: [],
		configuration: true,
		make: { component: compatibleMake(compatibleFlow) },
		status: { component: ModelProviderStatus, read: STATUS_READ },
		settings: { component: modelProviderSettings(compatibleFlow, true), read: SETTINGS_READ },
	});
	self.contribute(Components, [
		componentOf(ModelPicker, ModelPickerView),
		componentOf(ModelsRow, ModelsRowView),
		componentOf(ModelsRefreshedRow, ModelsRefreshedRowView),
		componentOf(ModelCommands, ModelCommandsView),
		componentOf(ModelChoices, ModelChoicesView),
		componentOf(ThinkingChoices, ThinkingChoicesView),
		componentOf(PromptCacheSettings, PromptCacheSettingsView),
		componentOf(ProviderMark, ProviderMarkView),
	]);
	modelCommands(self);
	modelMentionPage(self);
	self.contribute(Translations, messages.translations);
});
