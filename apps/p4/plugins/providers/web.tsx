// The providers plugin's web facet (target §5, §7).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Components, componentOf, interfaceHeading, NeurologyIcon, thingPage } from "@earendil-works/p4/v1/web";
import { compatibleMake } from "./compatible-make.tsx";
import { BUILT_IN_MODEL_PROVIDERS, CompatibleKind, ModelProviderV5 } from "./contract.ts";
import {
	ModelChoices,
	ModelCommands,
	ModelPicker,
	ModelProviderPane,
	ModelsRefreshedRow,
	ModelsRow,
	PromptCacheSettings,
	ProviderModelsList,
} from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { ModelChoicesView, ModelCommandsView, modelCommands } from "./model-commands.tsx";
import { modelMentionPage } from "./model-mention-web.ts";
import { ModelPickerView } from "./model-picker.tsx";
import {
	ModelProviderPaneView,
	ModelProviderStatus,
	ModelsRefreshedRowView,
	ModelsRowView,
	modelProviderSettings,
	SETTINGS_READ,
	STATUS_READ,
} from "./model-provider-settings.tsx";
import { ModelList } from "./model-sheet.tsx";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";
import { signInMake } from "./sign-in-make.tsx";

export default defineFacet((_host, self) => {
	// A login is configuration: shared through its place, never on its own (no Share on its face, no invite to it).
	interfaceHeading(self, ModelProviderV5, {
		title: messages.message("modelProvider"),
		icon: NeurologyIcon,
		face: { share: false },
	});
	for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, in its order.
		const { name } = BUILT_IN_PROVIDERS[at]!;
		const flow = flowOf(Kind);
		thingPage(self, Kind, {
			title: messages.message("providerText", name),
			icon: NeurologyIcon,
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
		componentOf(ModelProviderPane, ModelProviderPaneView),
		componentOf(ProviderModelsList, ModelList),
		componentOf(ModelsRow, ModelsRowView),
		componentOf(ModelsRefreshedRow, ModelsRefreshedRowView),
		componentOf(ModelCommands, ModelCommandsView),
		componentOf(ModelChoices, ModelChoicesView),
		componentOf(PromptCacheSettings, PromptCacheSettingsView),
	]);
	modelCommands(self);
	modelMentionPage(self);
	self.contribute(Translations, messages.translations);
});
