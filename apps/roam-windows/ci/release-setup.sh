#!/usr/bin/env bash
# Sets up what pi-roam-windows-release.yml signs and publishes with (ERNDL-1327, ERNDL-1710): its two GitHub
# environments, one per variant (README, "Variants"), and the Azure identity their release jobs sign in as, allowed to
# sign with Earendil Inc.'s Artifact Signing certificate profile. The Windows counterpart of
# apps/roam-mac/scripts/release-keys.sh, but nothing secret passes through it: azure/login trades the job's GitHub OIDC
# token for the identity's token (a federated credential per environment), so each environment holds three IDs and no
# secret, and this script handles IDs and names only. The environments' names are the workflow's DEV_ENVIRONMENT
# (pi-roam-windows-dev-release: Pi Roam Dev's nightly and test) and PUBLIC_ENVIRONMENT (pi-roam-windows-release: Pi
# Roam's stable). Two people run it, in this order (README, "CI"):
#
#   1. someone who may register apps in the Azure tenant, once, where the signing identity of before the variants
#      exists: rename its app registration to this script's (APP_NAME), so azure reuses it and its client ID stays:
#        az ad app update --id <its client ID> --display-name "earendil-works/pi pi-roam-windows"
#   2. an admin of the repository (GitHub):
#     ci/release-setup.sh environments     create both environments, deploying from main only; the public one with the
#                                          signed-in gh user among its required reviewers (self-review allowed, so one
#                                          person can approve their own run; more reviewers in the repository's
#                                          Settings, Environments), the dev one with none set here
#   3. someone who may register apps in the Azure tenant and assign roles on the profile, after `az login`:
#     ci/release-setup.sh azure            check the account and the profile (Active, its subject, the account's URI),
#                                          then make or reuse the app registration (renamed in 1: the client ID it
#                                          prints is that app's), its service principal, its federated credential for
#                                          each environment and its role on the profile
#   4. the admin: each environment's variables AZURE_CLIENT_ID, AZURE_TENANT_ID and AZURE_SUBSCRIPTION_ID with
#      `gh variable set`, as azure prints the commands with the IDs
#   5. anyone:
#     ci/release-setup.sh status           what is set up, by name (with az signed in, the Azure side too: any
#                                          federated credential of the app but the two named unexpected, and whether
#                                          the workflow's constants are the account's and the profile's)
#   6. last, once the variants publish: retire what was before them, by hand. The app's federated credential
#      pi-windows-release (az ad app federated-credential delete --id <client ID> --federated-credential-id
#      pi-windows-release), then the environments pi-windows-release and pi-windows-nightly-publish (gh api -X DELETE
#      repos/earendil-works/pi/environments/<name>). dl's pi-windows-dev takes no publish whatever the environments
#      (frozen in dl's config), and stays served for the installed packages of before the variants that read its feed.
#
# Each part can run again: what is set up already stays, and it says so. REPO overrides the repository (default
# earendil-works/pi), ARTIFACT_SIGNING_ACCOUNT and ARTIFACT_SIGNING_PROFILE the account and the profile (default
# earendilcodesigning and earendil-public). Needs jq, and gh (GitHub's parts) or az (Azure's; it installs its
# artifact-signing extension on first use). Docs: Microsoft Learn's "Assign roles in Artifact Signing", "Set up signing
# integrations to use Artifact Signing", "az artifact-signing", "Create a trust relationship between an app and an
# external identity provider" and "Authenticate to Azure from GitHub Actions by OpenID Connect"; GitHub Docs' "REST API
# endpoints for deployment environments" (required reviewers among them), "... for deployment branch policies" and
# "OpenID Connect reference".
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${REPO:-earendil-works/pi}"
ACCOUNT="${ARTIFACT_SIGNING_ACCOUNT:-earendilcodesigning}"
PROFILE="${ARTIFACT_SIGNING_PROFILE:-earendil-public}"
WORKFLOW=../../.github/workflows/pi-roam-windows-release.yml
# The identity: one app registration of this name for both variants, its service principal, and one federated
# credential per environment, named after it, that takes GitHub's tokens for jobs in that environment (the token's
# `sub` in the repository's default format).
APP_NAME="$REPO pi-roam-windows"
ISSUER=https://token.actions.githubusercontent.com
AUDIENCE=api://AzureADTokenExchange
# A built-in role, called Trusted Signing Certificate Profile Signer before; its ID stays.
ROLE_NAME="Artifact Signing Certificate Profile Signer"
ROLE_ID=2837e146-70d7-4cfd-ad55-7efa6464f958
# An environment's branch policy that deploys from its branch policies only, as GitHub states it.
MAIN_ONLY='{"protected_branches":false,"custom_branch_policies":true}'

fail() {
	echo "release-setup: $*" >&2
	exit 1
}

# Prints the workflow's setting $1 (a top-level `env:` entry).
workflow_setting() {
	local value
	value="$(sed -n "s/^  $1: //p" "$WORKFLOW")"
	[ -n "$value" ] || fail "pi-roam-windows-release.yml sets no $1"
	echo "$value"
}

DEV_ENVIRONMENT="$(workflow_setting DEV_ENVIRONMENT)"
PUBLIC_ENVIRONMENT="$(workflow_setting PUBLIC_ENVIRONMENT)"

# The subject of GitHub's tokens for jobs in environment $1, which its federated credential names.
token_subject() { echo "repo:$REPO:environment:$1"; }

environments() {
	oidc_subject || fail "the federated credentials' subjects would not match (above)"
	protect "$DEV_ENVIRONMENT" null
	protect "$PUBLIC_ENVIRONMENT" "$(gh api user --jq .id)"
}

# Fails, saying why, unless GitHub's tokens for an environment's jobs have the subject the federated credentials name:
# the default format with the repository's name (immutable subjects, opted into, name its IDs too).
oidc_subject() {
	local template
	template="$(gh api "repos/$REPO/actions/oidc/customization/sub")" || return 1
	if ! jq -e --arg prefix "repo:$REPO" \
		'.use_default and (.use_immutable_subject | not) and (.sub_claim_prefix // $prefix) == $prefix' \
		<<<"$template" >/dev/null; then
		echo "release-setup: $REPO's OIDC subject is not $(token_subject "<environment>")'s format: $template" >&2
		return 1
	fi
}

# Makes environment $1 deploy from the branch main only and, given a GitHub user's ID $2 (null: none), have that user
# among its required reviewers, self-review allowed so one person can approve a run they started; or says it does
# already. Reviewers it has stay: a PUT sets an environment's whole protection, so it names them again. Another branch
# or tag allowed fails.
protect() {
	local environment policy reviewed policies others
	environment="$(environment_settings "$1")"
	policy="$(jq -rc 'if . == {} then "none" else .deployment_branch_policy end' <<<"$environment")"
	reviewed="$(jq --argjson me "$2" '$me == null or any(.protection_rules[]?; .type == "required_reviewers"
		and (.prevent_self_review | not) and any(.reviewers[]; .type == "User" and .reviewer.id == $me))' \
		<<<"$environment")"
	if [ "$policy" = "$MAIN_ONLY" ] && [ "$reviewed" = true ]; then
		echo "$1: deploys from its branch policies only (unchanged)"
	else
		jq -c --argjson me "$2" --argjson policy "$MAIN_ONLY" '[.protection_rules[]?
			| select(.type == "required_reviewers")] as $rules
			| ([$rules[].reviewers[] | { type, id: .reviewer.id }] + if $me then [{ type: "User", id: $me }] else [] end
				| unique_by([.type, .id])) as $reviewers
			| { deployment_branch_policy: $policy }
			+ if $reviewers == [] then {} else {
				reviewers: $reviewers,
				prevent_self_review: (if $me then false else ($rules[0].prevent_self_review // false) end) } end' \
			<<<"$environment" | gh api -X PUT "repos/$REPO/environments/$1" --input - >/dev/null
		case "$policy" in
			none) echo "$1: created, deploying from its branch policies only" ;;
			"$MAIN_ONLY") echo "$1: deploys from its branch policies only (unchanged)" ;;
			*) echo "$1: deploys from its branch policies only (was ${policy/null/any branch})" ;;
		esac
	fi
	if [ "$2" != null ]; then
		if [ "$reviewed" = true ]; then
			echo "$1: you among its required reviewers, self-review allowed (unchanged)"
		else
			echo "$1: you added to its required reviewers, self-review allowed (more in the repository's Settings," \
				"Environments, $1, Required reviewers)"
		fi
	fi
	policies="$(branch_policies "$1")"
	if grep -qx "branch main" <<<"$policies"; then echo "$1: branch main (unchanged)"; else
		gh api -X POST "repos/$REPO/environments/$1/deployment-branch-policies" -f name=main -f type=branch >/dev/null
		echo "$1: branch main added"
	fi
	others="$(grep -vx "branch main" <<<"$policies" | paste -sd, - || true)"
	[ -z "$others" ] || fail "$1 also deploys from $others: remove that in the repository's Settings, Environments"
}

# Environment $1 as GitHub lists it (its branch policy, `null` for any branch, and its protection rules), `{}` when it
# does not exist. GitHub's environment names ignore case, so a PUT of $1 would change one named in another case, its
# reviewers not seen here: such an environment fails, for a person to rename it.
environment_settings() {
	local pages found
	pages="$(gh api --paginate "repos/$REPO/environments?per_page=100")" || exit 1
	found="$(jq -sc --arg name "$1" '[.[].environments[] | select((.name | ascii_downcase) == ($name | ascii_downcase))]
		| .[0] // {}' <<<"$pages")"
	[ "$(jq -r '.name // empty' <<<"$found")" = "$1" ] || [ "$found" = '{}' ] ||
		fail "the environment $(jq -r .name <<<"$found") is $1 in another case: rename it to $1 in the repository's" \
			"Settings, Environments"
	echo "$found"
}

# Environment $1's branch policies, a line `<type> <name>` each.
branch_policies() {
	local pages
	pages="$(gh api --paginate "repos/$REPO/environments/$1/deployment-branch-policies?per_page=100")" || exit 1
	jq -rs '.[].branch_policies[] | "\(.type) \(.name)"' <<<"$pages"
}

azure() {
	signed_in || fail "az is not signed in: az login --tenant <tenant>, then az account set --subscription <id>"
	signing
	[ "$profile_status" = Active ] || fail "certificate profile $PROFILE is $profile_status, not Active"
	[ -n "$subject" ] || fail "certificate profile $PROFILE has no active certificate"
	workflow_constants
	role_definition

	find_app
	if [ -z "$app_id" ]; then
		app_id="$(az ad app create --display-name "$APP_NAME" -o json | jq -r .appId)"
		echo "app registration \"$APP_NAME\": created, client ID $app_id"
	else
		echo "app registration \"$APP_NAME\": client ID $app_id (unchanged)"
	fi
	find_principal
	if [ -z "$principal_id" ]; then
		principal_id="$(az ad sp create --id "$app_id" -o json | jq -r .id)"
		echo "  service principal: created, object ID $principal_id"
	else
		echo "  service principal: object ID $principal_id (unchanged)"
	fi
	local environment
	for environment in "$DEV_ENVIRONMENT" "$PUBLIC_ENVIRONMENT"; do
		find_credential "$environment"
		if [ -z "$credential" ]; then
			az ad app federated-credential create --id "$app_id" -o json --parameters "$(jq -cn \
				--arg name "$environment" --arg issuer "$ISSUER" --arg subject "$(token_subject "$environment")" \
				--arg audience "$AUDIENCE" \
				'{ name: $name, issuer: $issuer, subject: $subject, audiences: [$audience] }')" >/dev/null
			echo "  federated credential $environment: created, for $(token_subject "$environment")"
		else
			echo "  federated credential $credential: for $(token_subject "$environment") (unchanged)"
		fi
	done
	find_assignment
	if [ -z "$assignment" ]; then
		az role assignment create --assignee-object-id "$principal_id" --assignee-principal-type ServicePrincipal \
			--role "$ROLE_ID" --scope "$profile_id" -o json >/dev/null
		echo "  role $ROLE_NAME on $PROFILE: assigned"
	else
		echo "  role $ROLE_NAME on $PROFILE: assigned (unchanged)"
	fi
	echo
	echo "For the repository's admin (after ci/release-setup.sh environments):"
	for environment in "$DEV_ENVIRONMENT" "$PUBLIC_ENVIRONMENT"; do
		cat <<-EOF
			  gh variable set AZURE_CLIENT_ID --env $environment --repo $REPO --body $app_id
			  gh variable set AZURE_TENANT_ID --env $environment --repo $REPO --body $tenant
			  gh variable set AZURE_SUBSCRIPTION_ID --env $environment --repo $REPO --body $subscription
		EOF
	done
}

# Reads az's signed-in tenant and subscription into $tenant and $subscription; fails when az is not signed in.
signed_in() {
	local account
	account="$(az account show -o json 2>/dev/null)" || return 1
	tenant="$(jq -r .tenantId <<<"$account")"
	subscription="$(jq -r .id <<<"$account")"
	echo "Azure: tenant $tenant, subscription $subscription ($(jq -r .name <<<"$account"))"
}

# Finds the account in the subscription and the profile in it, printing what the workflow takes from them: into
# $profile_id, $profile_status, $subject (the active certificates' one subject, empty without) and $endpoint.
signing() {
	local accounts profile subjects
	accounts="$(az artifact-signing list -o json | jq -c --arg name "$ACCOUNT" '[.[] | select(.name == $name)]')"
	[ "$(jq length <<<"$accounts")" = 1 ] ||
		fail "no Artifact Signing account $ACCOUNT in subscription $subscription (another: az account set)"
	endpoint="$(jq -r '.[0].accountUri' <<<"$accounts")"
	endpoint="${endpoint%/}"
	profile_id="$(jq -r '.[0].id' <<<"$accounts")/certificateProfiles/$PROFILE"
	profile="$(az artifact-signing certificate-profile show --ids "$profile_id" -o json)" ||
		fail "no certificate profile $PROFILE in $ACCOUNT"
	profile_status="$(jq -r .status <<<"$profile")"
	subjects="$(jq -r '[.certificates[]? | select(.status == "Active") | .subjectName] | unique | .[]' <<<"$profile")"
	[ "$(grep -c . <<<"$subjects")" -le 1 ] || fail "certificate profile $PROFILE has several subjects: $subjects"
	subject="$subjects"
	echo "account $ACCOUNT: URI $endpoint"
	echo "certificate profile $PROFILE: $profile_status, $(jq -r .profileType <<<"$profile"), subject ${subject:-none}"
}

# Says whether the workflow's constants are what signing found: the subject, the account's URI and name, the profile.
workflow_constants() {
	workflow_has RELEASE_PUBLISHER "$subject"
	workflow_has ARTIFACT_SIGNING_ENDPOINT "$endpoint"
	workflow_has ARTIFACT_SIGNING_ACCOUNT "$ACCOUNT"
	workflow_has ARTIFACT_SIGNING_PROFILE "$PROFILE"
}

# Says whether the workflow's constant $1 is $2, the value Azure gave.
workflow_has() {
	local value
	value="$(sed -n "s/^  $1: \"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" "$WORKFLOW")"
	if [ "$value" = "$2" ]; then echo "  the workflow's $1 is that"; else
		echo "  the workflow's $1 must be \"$2\" (it is \"$value\")"
	fi
}

# Fails unless Azure's role of $ROLE_NAME is $ROLE_ID, the one assigned.
role_definition() {
	local id
	id="$(az role definition list --name "$ROLE_NAME" -o json | jq -r '.[].name')"
	[ "$id" = "$ROLE_ID" ] || fail "Azure's role \"$ROLE_NAME\" is ${id:-none}, not $ROLE_ID"
}

# The app registration's client ID into $app_id, empty when there is none; several of the name fail.
find_app() {
	# `--display-name` lists the names that start with it.
	app_id="$(az ad app list --display-name "$APP_NAME" -o json |
		jq -r --arg name "$APP_NAME" '.[] | select(.displayName == $name) | .appId')"
	[ "$(grep -c . <<<"$app_id")" -le 1 ] || fail "several app registrations \"$APP_NAME\": keep one"
}

# The app's service principal's object ID into $principal_id, empty when there is none.
find_principal() {
	principal_id="$(az ad sp list --filter "appId eq '$app_id'" -o json | jq -r '.[].id')"
}

# The name of the app's federated credential for environment $1's tokens into $credential, empty when there is none.
# One for the subject with other audiences, or the environment's name taken by another subject, fails.
find_credential() {
	local credentials subject
	subject="$(token_subject "$1")"
	credentials="$(az ad app federated-credential list --id "$app_id" -o json)"
	credential="$(jq -r --arg issuer "$ISSUER" --arg subject "$subject" --arg audience "$AUDIENCE" \
		'.[] | select(.issuer == $issuer and .subject == $subject) |
		if .audiences == [$audience] then .name else error("\(.name) has audiences \(.audiences)") end' \
		<<<"$credentials")" || fail "the federated credential for $subject must have only the audience $AUDIENCE"
	[ -n "$credential" ] || ! jq -e --arg name "$1" 'any(.[]; .name == $name)' <<<"$credentials" >/dev/null ||
		fail "the app's federated credential $1 is not for $subject"
}

# The role assignment of $ROLE_ID to the service principal on the profile into $assignment, empty when there is none.
find_assignment() {
	# Scopes compare without case: one typed in the portal or by hand may differ in case from the profile's ID.
	assignment="$(az role assignment list --assignee-object-id "$principal_id" --role "$ROLE_ID" \
		--scope "$profile_id" -o json |
		jq -r --arg scope "$profile_id" '.[] | select((.scope | ascii_downcase) == ($scope | ascii_downcase)) | .id')"
}

status() {
	echo "$REPO"
	oidc_subject && echo "  OIDC subject of an environment's jobs: $(token_subject "<environment>")"
	local environment settings variables
	for environment in "$DEV_ENVIRONMENT" "$PUBLIC_ENVIRONMENT"; do
		settings="$(environment_settings "$environment")"
		case "$(jq -rc 'if . == {} then "none" else .deployment_branch_policy end' <<<"$settings")" in
			none) echo "  $environment: missing" && continue ;;
			null) echo "  $environment: deploys from any branch" ;;
			*) echo "  $environment: deploys from $(branch_policies "$environment" | paste -sd, -)" ;;
		esac
		jq -r '[.protection_rules[]? | select(.type == "required_reviewers")][0] // null
			| if . == null then "    required reviewers: none" else "    required reviewers: \([.reviewers[]
				| .reviewer.login // .reviewer.slug] | join(", ")) (self-review \(if .prevent_self_review then
				"prevented" else "allowed" end))" end' <<<"$settings"
		variables="$(gh variable list --env "$environment" --repo "$REPO" --json name |
			jq -r '[.[].name] | join(", ")')"
		echo "    variables: ${variables:-none}"
	done
	if ! command -v az >/dev/null || ! signed_in; then
		echo "Azure: az is not signed in, not checked"
		return
	fi
	signing
	workflow_constants
	find_app
	if [ -z "$app_id" ]; then echo "app registration \"$APP_NAME\": missing" && return; fi
	echo "app registration \"$APP_NAME\": client ID $app_id"
	find_principal
	if [ -z "$principal_id" ]; then echo "  service principal: missing" && return; fi
	for environment in "$DEV_ENVIRONMENT" "$PUBLIC_ENVIRONMENT"; do
		find_credential "$environment"
		echo "  federated credential for $(token_subject "$environment"): ${credential:-missing}"
	done
	az ad app federated-credential list --id "$app_id" -o json | jq -r --arg issuer "$ISSUER" \
		--arg dev "$(token_subject "$DEV_ENVIRONMENT")" --arg public "$(token_subject "$PUBLIC_ENVIRONMENT")" \
		'.[] | select(.issuer != $issuer or (.subject != $dev and .subject != $public))
		| "  federated credential \(.name): unexpected, for \(.subject) (remove it unless it is wanted)"'
	find_assignment
	if [ -n "$assignment" ]; then echo "  role $ROLE_NAME on $PROFILE: assigned"; else
		echo "  role $ROLE_NAME on $PROFILE: missing"
	fi
}

case "${1:-}" in
	environments) environments ;;
	azure) azure ;;
	status) status ;;
	*)
		awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"
		exit 1
		;;
esac
