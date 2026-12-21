# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): ci/test.sh sources it first
# ci/release-setup.sh (ERNDL-1327, ERNDL-1710), against stand-ins of GitHub's and Azure's command-line tools that keep
# what they were asked to make in $scratch/state and log every call: both variants' environments made deploying from
# main only, once, the public one with the signed-in user among its required reviewers (self-review allowed) beside
# those it had; the Azure identity made once and found again (one app registration, its service principal, a federated
# credential per environment, the signer's role on the profile), never a second, and the admin's `gh variable set`
# commands printed for both environments with its IDs; a profile that is not Active fails before anything is made.

client=11111111-1111-1111-1111-111111111111
tenant=22222222-2222-2222-2222-222222222222
subscription=33333333-3333-3333-3333-333333333333
group="/subscriptions/$subscription/resourceGroups/signing"
account_id="$group/providers/Microsoft.CodeSigning/codeSigningAccounts/earendilcodesigning"
publisher="CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US"
role=2837e146-70d7-4cfd-ad55-7efa6464f958
dev=pi-roam-windows-dev-release
public=pi-roam-windows-release
# The signed-in gh user's ID.
me=42

# A federated credential's issuer, audience and subject for environment $1's tokens.
credential() {
	jq -n --arg subject "repo:earendil-works/pi:environment:$1" '{ issuer: "https://token.actions.githubusercontent.com",
		subject: $subject, audiences: ["api://AzureADTokenExchange"] }'
}

# What release-setup.sh says for its arguments, with the stand-ins first on PATH (stand_ins first).
release_setup() {
	PATH="$scratch/bin:$PATH" STUB_STATE="$scratch/state" ci/release-setup.sh "$@"
}

# The calls the stand-ins logged that match $1.
calls() { grep -c -- "$1" "$scratch/state/log" || true; }

# The stand-ins of gh and az, and their state: a repository with the default OIDC subject and no environment; a
# subscription holding the account with an Active profile, the signer's role defined, nothing else made.
stand_ins() {
	mkdir -p "$scratch/bin" "$scratch/state/env" "$scratch/state/az"
	: >"$scratch/state/log"
	echo 0 >"$scratch/state/az/next"
	echo '{"use_default": true, "use_immutable_subject": false, "sub_claim_prefix": "repo:earendil-works/pi"}' \
		>"$scratch/state/oidc"
	cat >"$scratch/bin/gh" <<-'STUB'
		#!/bin/bash
		set -euo pipefail
		echo "gh $*" >>"$STUB_STATE/log"
		env="$STUB_STATE/env"
		case "$1 $2" in
			"api repos/earendil-works/pi/actions/oidc/customization/sub") cat "$STUB_STATE/oidc" ;;
			"api user") echo 42 ;;
			"api --paginate")
				case "$3" in
					*/deployment-branch-policies\?*)
						name="${3%/deployment-branch-policies*}"
						jq -Rn '{ branch_policies: [inputs | split(" ") | { type: .[0], name: .[1] }] }' \
							<"$env/${name##*/}/branches"
						;;
					repos/earendil-works/pi/environments\?per_page=100)
						for dir in "$env"/*/; do
							[ -d "$dir" ] || continue
							name="${dir%/}"
							jq -n --arg name "${name##*/}" --argjson policy "$(cat "$dir/policy")" \
								--argjson rules "$(cat "$dir/rules")" \
								'{ name: $name, deployment_branch_policy: $policy, protection_rules: $rules }'
						done | jq -s '{ environments: . }'
						;;
					*) exit 9 ;;
				esac
				;;
			"api -X")
				case "$3 $4 ${6:-} ${8:-}" in
					"PUT repos/earendil-works/pi/environments/"*)
						# As GitHub: the PUT sets the environment's whole protection, its reviewers as it lists them.
						dir="$env/${4##*/}"
						mkdir -p "$dir/vars"
						touch "$dir/branches"
						body="$(cat)"
						jq -c .deployment_branch_policy <<<"$body" >"$dir/policy"
						jq -c 'if .reviewers then [{ type: "required_reviewers", prevent_self_review,
							reviewers: [.reviewers[] | { type, reviewer: { id, login: "user-\(.id)" } }] }] else [] end' \
							<<<"$body" >"$dir/rules"
						;;
					"POST repos/earendil-works/pi/environments/"*"/deployment-branch-policies name=main type=branch")
						name="${4%/deployment-branch-policies}"
						echo "branch main" >>"$env/${name##*/}/branches"
						;;
					*) exit 9 ;;
				esac
				;;
			"variable list") ls "$env/$4/vars" | jq -R '{ name: . }' | jq -s . ;;
			*) exit 9 ;;
		esac
	STUB
	cat >"$scratch/bin/az" <<-'STUB'
		#!/bin/bash
		set -euo pipefail
		echo "az $*" >>"$STUB_STATE/log"
		state="$STUB_STATE/az"
		# The value of option $1 among the arguments after it.
		value() {
			local option="$1"
			shift
			while [ $# -gt 1 ]; do
				if [ "$1" = "$option" ]; then echo "$2" && return; fi
				shift
			done
			exit 9
		}
		# A new ID, counted up.
		new_id() {
			local n
			n=$(($(cat "$state/next") + 1))
			echo "$n" >"$state/next"
			printf 'aaaaaaaa-0000-0000-0000-%012d\n' "$n"
		}
		# Appends object $2 to the list in file $1 and prints it.
		append() { jq --argjson item "$2" '. + [$item]' "$1" >"$1.new" && mv "$1.new" "$1" && echo "$2"; }
		case "$1 $2 $3" in
			"account show -o") cat "$state/account.json" ;;
			"artifact-signing list -o") cat "$state/accounts.json" ;;
			"artifact-signing certificate-profile show")
				[ "$(value --ids "$@")" = "$(jq -r .id "$state/profile.json")" ] || exit 3
				cat "$state/profile.json"
				;;
			"role definition list")
				jq --arg name "$(value --name "$@")" '[.[] | select(.roleName == $name or .name == $name)]' \
					"$state/roles.json"
				;;
			"ad app list")
				jq --arg name "$(value --display-name "$@")" '[.[] | select(.displayName | startswith($name))]' \
					"$state/apps.json"
				;;
			"ad app create")
				append "$state/apps.json" "$(jq -n --arg name "$(value --display-name "$@")" --arg id "$(new_id)" \
					'{ displayName: $name, appId: $id }')"
				;;
			"ad sp list")
				[[ "$(value --filter "$@")" =~ ^appId\ eq\ \'(.*)\'$ ]] || exit 9
				jq --arg app "${BASH_REMATCH[1]}" '[.[] | select(.appId == $app)]' "$state/sps.json"
				;;
			"ad sp create")
				append "$state/sps.json" "$(jq -n --arg app "$(value --id "$@")" --arg id "$(new_id)" \
					'{ appId: $app, id: $id }')"
				;;
			"ad app federated-credential")
				case "$4" in
					list)
						jq --arg app "$(value --id "$@")" '[.[] | select(.app == $app) | del(.app)]' \
							"$state/credentials.json"
						;;
					create)
						append "$state/credentials.json" "$(jq -c --arg app "$(value --id "$@")" '. + { app: $app }' \
							<<<"$(value --parameters "$@")")"
						;;
					*) exit 9 ;;
				esac
				;;
			"role assignment list")
				jq --arg principal "$(value --assignee-object-id "$@")" --arg role "$(value --role "$@")" \
					'[.[] | select(.principalId == $principal and (.roleDefinitionId | endswith($role)))]' \
					"$state/assignments.json"
				;;
			"role assignment create")
				[ "$(value --assignee-principal-type "$@")" = ServicePrincipal ] || exit 9
				append "$state/assignments.json" "$(jq -n --arg principal "$(value --assignee-object-id "$@")" \
					--arg role "$(value --role "$@")" --arg scope "$(value --scope "$@")" --arg id "$(new_id)" \
					'{ id: $id, principalId: $principal, scope: $scope,
						roleDefinitionId: "/providers/Microsoft.Authorization/roleDefinitions/\($role)" }')"
				;;
			*) exit 9 ;;
		esac
	STUB
	chmod +x "$scratch/bin/gh" "$scratch/bin/az"
	local az="$scratch/state/az"
	jq -n --arg id "$subscription" --arg tenant "$tenant" '{ id: $id, tenantId: $tenant, name: "Earendil" }' \
		>"$az/account.json"
	jq -n --arg id "$account_id" '[
		{ id: $id, name: "earendilcodesigning", accountUri: "https://eus.codesigning.azure.net/" },
		{ id: "\($id)-other", name: "earendilcodesigning-other", accountUri: "https://weu.codesigning.azure.net/" }]' \
		>"$az/accounts.json"
	profile Active
	jq -n --arg role "$role" '[{ name: $role, roleName: "Artifact Signing Certificate Profile Signer" }]' \
		>"$az/roles.json"
	for list in apps sps credentials assignments; do echo '[]' >"$az/$list.json"; done
}

# The commands azure prints for the repository's admin, for the client ID $1 and the repository $2 (default
# earendil-works/pi): the same three for each environment.
variables_commands() {
	local set="  gh variable set" to environment
	for environment in "$dev" "$public"; do
		to="--env $environment --repo ${2:-earendil-works/pi} --body"
		printf '%s\n' "$set AZURE_CLIENT_ID $to $1" "$set AZURE_TENANT_ID $to $tenant" \
			"$set AZURE_SUBSCRIPTION_ID $to $subscription"
	done
}

# The profile, its status $1, with an active and an expired certificate of the publisher.
profile() {
	jq -n --arg id "$account_id/certificateProfiles/earendil-public" --arg status "$1" --arg subject "$publisher" '{
		id: $id, name: "earendil-public", profileType: "PublicTrust", status: $status,
		certificates: [{ subjectName: $subject, status: "Expired" }, { subjectName: $subject, status: "Active" }] }' \
		>"$scratch/state/az/profile.json"
}

test_environments_are_made_deploying_from_main_only_and_a_second_run_changes_nothing() {
	stand_ins
	local environment said
	said="$(expect_success release_setup environments)"
	grep -qxF "$dev: created, deploying from its branch policies only" <<<"$said" || fail "dev not created: $said"
	grep -qxF "$public: created, deploying from its branch policies only" <<<"$said" || fail "public not created: $said"
	grep -qF "$public: you added to its required reviewers, self-review allowed" <<<"$said" || fail "no reviewer: $said"
	for environment in "$dev" "$public"; do
		[ "$(cat "$scratch/state/env/$environment/policy")" = \
			'{"protected_branches":false,"custom_branch_policies":true}' ] || fail "$environment's policy"
		[ "$(cat "$scratch/state/env/$environment/branches")" = "branch main" ] || fail "$environment's branches"
	done
	[ "$(cat "$scratch/state/env/$dev/rules")" = "[]" ] || fail "dev's rules: $(cat "$scratch/state/env/$dev/rules")"
	reviewers "$public" "[[\"User\",$me]] false"
	[ "$(calls "api -X PUT")" = 2 ] && [ "$(calls "api -X POST")" = 2 ] || fail "calls: $(cat "$scratch/state/log")"
	[ "$(expect_success release_setup environments | grep -c "(unchanged)")" = 5 ] || fail "the second run changed"
	[ "$(calls "api -X")" = 4 ] || fail "the second run wrote: $(cat "$scratch/state/log")"
}

# Fails unless environment $1's required reviewers, as `[[type, id], ...] <prevent_self_review>`, are $2.
reviewers() {
	local said
	said="$(jq -c '[.[] | select(.type == "required_reviewers")][0] | [.reviewers[] | [.type, .reviewer.id]],
		.prevent_self_review' "$scratch/state/env/$1/rules" | paste -sd' ' -)"
	[ "$said" = "$2" ] || fail "$1's reviewers: $said, not $2"
}

test_the_public_environment_keeps_its_reviewers_and_gets_the_user_with_self_review_allowed() {
	stand_ins
	local dir="$scratch/state/env/$public"
	mkdir -p "$dir/vars"
	echo '{"protected_branches":false,"custom_branch_policies":true}' >"$dir/policy"
	echo "branch main" >"$dir/branches"
	echo '[{ "type": "required_reviewers", "prevent_self_review": true,
		"reviewers": [{ "type": "Team", "reviewer": { "id": 7, "slug": "releasers" } }] }]' >"$dir/rules"
	expect_success release_setup environments | grep -qF "$public: you added to its required reviewers" ||
		fail "not added"
	reviewers "$public" "[[\"Team\",7],[\"User\",$me]] false"
	# The user a reviewer already, self-review prevented: allowed again, the reviewers kept.
	jq '.[0].prevent_self_review = true' "$dir/rules" >"$dir/rules.new" && mv "$dir/rules.new" "$dir/rules"
	expect_success release_setup environments >/dev/null
	reviewers "$public" "[[\"Team\",7],[\"User\",$me]] false"
	# A dev environment's reviewers (set by hand) stay when its branch policy is set again.
	mkdir -p "$scratch/state/env/$dev/vars"
	echo null >"$scratch/state/env/$dev/policy"
	: >"$scratch/state/env/$dev/branches"
	echo '[{ "type": "required_reviewers", "prevent_self_review": true,
		"reviewers": [{ "type": "User", "reviewer": { "id": 9, "login": "someone" } }] }]' >"$scratch/state/env/$dev/rules"
	expect_success release_setup environments >/dev/null
	reviewers "$dev" '[["User",9]] true'
}

test_an_environment_from_any_branch_is_limited_to_main_and_one_with_another_branch_fails() {
	stand_ins
	mkdir -p "$scratch/state/env/$dev/vars"
	echo null >"$scratch/state/env/$dev/policy"
	echo '[]' >"$scratch/state/env/$dev/rules"
	: >"$scratch/state/env/$dev/branches"
	expect_success release_setup environments |
		grep -qF "$dev: deploys from its branch policies only (was any branch)" || fail "not limited"
	echo "branch release" >>"$scratch/state/env/$public/branches"
	expect_failure "$public also deploys from branch release" release_setup environments
}

test_an_environment_named_in_another_case_fails_before_its_put() {
	stand_ins
	local dir="$scratch/state/env/Pi-Roam-Windows-Release"
	mkdir -p "$dir/vars"
	echo '{"protected_branches":false,"custom_branch_policies":true}' >"$dir/policy"
	echo "branch main" >"$dir/branches"
	echo '[{ "type": "required_reviewers", "prevent_self_review": false,
		"reviewers": [{ "type": "Team", "reviewer": { "id": 7, "slug": "releasers" } }] }]' >"$dir/rules"
	expect_failure "the environment Pi-Roam-Windows-Release is $public in another case" release_setup environments
	[ "$(calls "api -X PUT repos/earendil-works/pi/environments/$public")" = 0 ] ||
		fail "it changed: $(cat "$scratch/state/log")"
	expect_failure "the environment Pi-Roam-Windows-Release is $public in another case" release_setup status
}

test_a_repository_whose_oidc_subject_differs_is_refused_before_any_change() {
	stand_ins
	local template
	for template in '{"use_default": true, "use_immutable_subject": true}' \
		'{"use_default": true, "sub_claim_prefix": "repo:earendil-works@1/pi@2"}' \
		'{"use_default": false, "include_claim_keys": ["repo", "context", "job_workflow_ref"]}'; do
		echo "$template" >"$scratch/state/oidc"
		expect_failure "OIDC subject is not repo:earendil-works/pi:environment:<environment>'s format" \
			release_setup environments
	done
	[ "$(calls "api -X")" = 0 ] || fail "it changed: $(cat "$scratch/state/log")"
}

test_azure_makes_the_identity_once_and_a_second_run_changes_nothing() {
	stand_ins
	local az="$scratch/state/az" said app principal
	said="$(expect_success release_setup azure)"
	app="$(jq -r '.[0].appId' "$az/apps.json")"
	principal="$(jq -r '.[0].id' "$az/sps.json")"
	grep -qF "certificate profile earendil-public: Active, PublicTrust, subject $publisher" <<<"$said" ||
		fail "no subject: $said"
	grep -qF "account earendilcodesigning: URI https://eus.codesigning.azure.net" <<<"$said" || fail "no URI: $said"
	[[ "$said" == *"$(variables_commands "$app")"* ]] || fail "no commands: $said"
	jq -e --arg app "$app" --arg dev "$dev" --arg public "$public" --argjson for_dev "$(credential "$dev")" \
		--argjson for_public "$(credential "$public")" \
		'. == [{ app: $app, name: $dev } + $for_dev, { app: $app, name: $public } + $for_public]' \
		"$az/credentials.json" >/dev/null || fail "credentials: $(cat "$az/credentials.json")"
	jq -e --arg principal "$principal" --arg scope "$account_id/certificateProfiles/earendil-public" \
		--arg role "$role" '. == [{ id: .[0].id, principalId: $principal, scope: $scope,
			roleDefinitionId: "/providers/Microsoft.Authorization/roleDefinitions/\($role)" }]' \
		"$az/assignments.json" >/dev/null || fail "assignment: $(cat "$az/assignments.json")"
	[ "$(calls " create ")" = 5 ] || fail "calls: $(cat "$scratch/state/log")"
	said="$(expect_success release_setup azure)"
	[ "$(grep -c "(unchanged)" <<<"$said")" = 5 ] || fail "the second run: $said"
	[ "$(calls " create ")" = 5 ] || fail "the second run made more: $(cat "$scratch/state/log")"
	# Another repository's identity is an app of its own, and its commands name that repository.
	said="$(REPO=octo-org/octo-repo expect_success release_setup azure)"
	app="$(jq -r '.[] | select(.displayName == "octo-org/octo-repo pi-roam-windows") | .appId' "$az/apps.json")"
	[[ "$said" == *"$(variables_commands "$app" octo-org/octo-repo)"* ]] || fail "no commands: $said"
}

test_azure_reuses_an_app_credential_and_assignment_made_before() {
	stand_ins
	local az="$scratch/state/az" scope said
	# Made by hand: an app whose name starts with the app's, the credential under another name, the scope in lower case.
	scope="$(tr '[:upper:]' '[:lower:]' <<<"$account_id/certificateProfiles/earendil-public")"
	jq -n --arg client "$client" '[{ displayName: "earendil-works/pi pi-roam-windows (old)", appId: "other" },
		{ displayName: "earendil-works/pi pi-roam-windows", appId: $client }]' >"$az/apps.json"
	jq -n --arg client "$client" '[{ appId: $client, id: "principal" }]' >"$az/sps.json"
	jq -n --arg client "$client" --argjson for_dev "$(credential "$dev")" --argjson for_public "$(credential "$public")" \
		'[{ app: $client, name: "github-dev" } + $for_dev, { app: $client, name: "github" } + $for_public]' \
		>"$az/credentials.json"
	jq -n --arg scope "$scope" --arg role "$role" '[{ id: "assignment", principalId: "principal", scope: $scope,
		roleDefinitionId: "/providers/Microsoft.Authorization/roleDefinitions/\($role)" }]' >"$az/assignments.json"
	said="$(expect_success release_setup azure)"
	[[ "$said" == *"$(variables_commands "$client")"* ]] || fail "no commands: $said"
	grep -qF "federated credential github-dev: for repo:earendil-works/pi:environment:$dev" <<<"$said" ||
		fail "dev's credential not found: $said"
	grep -qF "federated credential github: for repo:earendil-works/pi:environment:$public" <<<"$said" ||
		fail "public's credential not found: $said"
	[ "$(calls " create ")" = 0 ] || fail "made a second: $(cat "$scratch/state/log")"
}

test_the_app_of_before_renamed_keeps_its_client_id_and_its_old_credential_is_named_unexpected() {
	stand_ins
	local az="$scratch/state/az" said
	# The identity of before the variants, its app renamed to the script's: its credential for pi-windows-release, its
	# role on the profile.
	jq -n --arg client "$client" '[{ displayName: "earendil-works/pi pi-roam-windows", appId: $client }]' \
		>"$az/apps.json"
	jq -n --arg client "$client" '[{ appId: $client, id: "principal" }]' >"$az/sps.json"
	jq -n --arg client "$client" --argjson old "$(credential pi-windows-release)" \
		'[{ app: $client, name: "pi-windows-release" } + $old]' >"$az/credentials.json"
	jq -n --arg scope "$account_id/certificateProfiles/earendil-public" --arg role "$role" '[{ id: "assignment",
		principalId: "principal", scope: $scope,
		roleDefinitionId: "/providers/Microsoft.Authorization/roleDefinitions/\($role)" }]' >"$az/assignments.json"
	said="$(expect_success release_setup azure)"
	[[ "$said" == *"$(variables_commands "$client")"* ]] || fail "not the old client ID: $said"
	[ "$(calls " create ")" = 2 ] || fail "made more than the two credentials: $(cat "$scratch/state/log")"
	jq -e 'map(.name) == ["pi-windows-release", "pi-roam-windows-dev-release", "pi-roam-windows-release"]' \
		"$az/credentials.json" >/dev/null || fail "credentials: $(cat "$az/credentials.json")"
	release_setup environments >/dev/null
	said="$(expect_success release_setup status)"
	local old="repo:earendil-works/pi:environment:pi-windows-release"
	grep -qxF "  federated credential pi-windows-release: unexpected, for $old (remove it unless it is wanted)" \
		<<<"$said" || fail "the old credential not named: $said"
	[ "$(grep -c "unexpected" <<<"$said")" = 1 ] || fail "others named unexpected: $said"
}

test_azure_refuses_a_credential_named_for_an_environment_but_for_another_subject() {
	stand_ins
	local az="$scratch/state/az"
	jq -n --arg client "$client" '[{ displayName: "earendil-works/pi pi-roam-windows", appId: $client }]' \
		>"$az/apps.json"
	jq -n --arg client "$client" '[{ appId: $client, id: "principal" }]' >"$az/sps.json"
	jq -n --arg client "$client" --arg public "$public" --argjson for_dev "$(credential "$dev")" \
		'[{ app: $client, name: $public } + $for_dev]' >"$az/credentials.json"
	expect_failure "the app's federated credential $public is not for repo:earendil-works/pi:environment:$public" \
		release_setup azure
}

test_azure_fails_before_making_anything_when_the_profile_is_not_active() {
	stand_ins
	profile Suspended
	expect_failure "certificate profile earendil-public is Suspended, not Active" release_setup azure
	ARTIFACT_SIGNING_PROFILE=earendil-other \
		expect_failure "no certificate profile earendil-other in earendilcodesigning" release_setup azure
	[ "$(calls " create ")" = 0 ] || fail "made: $(cat "$scratch/state/log")"
}

test_status_names_what_is_set_up() {
	stand_ins
	local said
	release_setup environments >/dev/null
	touch "$scratch/state/env/$public/vars/"{AZURE_CLIENT_ID,AZURE_TENANT_ID,AZURE_SUBSCRIPTION_ID}
	release_setup azure >/dev/null
	said="$(expect_success release_setup status)"
	grep -qxF "  $dev: deploys from branch main" <<<"$said" || fail "no dev environment: $said"
	grep -qxF "  $public: deploys from branch main" <<<"$said" || fail "no public environment: $said"
	grep -qxF "    required reviewers: none" <<<"$said" || fail "dev's reviewers: $said"
	grep -qxF "    required reviewers: user-$me (self-review allowed)" <<<"$said" || fail "public's reviewers: $said"
	grep -qxF "    variables: none" <<<"$said" || fail "dev's variables: $said"
	grep -qxF "    variables: AZURE_CLIENT_ID, AZURE_SUBSCRIPTION_ID, AZURE_TENANT_ID" <<<"$said" ||
		fail "no variables: $said"
	grep -qxF "  federated credential for repo:earendil-works/pi:environment:$dev: $dev" <<<"$said" ||
		fail "no dev credential: $said"
	grep -qxF "  federated credential for repo:earendil-works/pi:environment:$public: $public" <<<"$said" ||
		fail "no public credential: $said"
	grep -qxF "  role Artifact Signing Certificate Profile Signer on earendil-public: assigned" <<<"$said" ||
		fail "no assignment: $said"
	# The real workflow's constants, which are the profile's and the account's.
	[ "$(grep -c "^  the workflow's [A-Z_]* is that$" <<<"$said")" = 4 ] || fail "the workflow's constants: $said"
	[ "$(calls " create ")" = 5 ] || fail "status changed: $(cat "$scratch/state/log")"
}
