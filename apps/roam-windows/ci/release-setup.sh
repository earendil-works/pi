#!/usr/bin/env bash
# Sets up what pi-roam-windows-release.yml signs and publishes with (ERNDL-1327, ERNDL-1710): its two GitHub
# environments, and the Azure identity its release job signs in as, allowed to sign with Earendil Inc.'s Artifact
# Signing certificate profile. The Windows counterpart of apps/p2-mac/scripts/release-secrets.sh, but nothing secret
# passes through it: azure/login trades the job's GitHub OIDC token for the identity's token (a federated credential),
# so pi-windows-release holds three IDs and no secret, and this script handles IDs and names only. Two people run it:
#
#   an admin of the repository (GitHub), first and last:
#     ci/release-setup.sh environments     create pi-windows-release and pi-windows-nightly-publish, deploying from
#                                          main only
#     ci/release-setup.sh variables <client-id> <tenant-id> <subscription-id>
#                                          set pi-windows-release's AZURE_CLIENT_ID, AZURE_TENANT_ID and
#                                          AZURE_SUBSCRIPTION_ID (azure prints this command with the IDs)
#   someone who may register apps in the Azure tenant and assign roles on the profile, after `az login`:
#     ci/release-setup.sh azure            check the account and the profile (Active, its subject, the account's URI),
#                                          then make or reuse the app registration, its service principal, its
#                                          federated credential for pi-windows-release and its role on the profile
#   anyone:
#     ci/release-setup.sh status           what is set up, by name (with az signed in, the Azure side too, and
#                                          whether the workflow's constants are the account's and the profile's)
#
# Each part can run again: what is set up already stays, and it says so. REPO overrides the repository (default
# earendil-works/pi), ARTIFACT_SIGNING_ACCOUNT and ARTIFACT_SIGNING_PROFILE the account and the profile (default
# earendilcodesigning and earendil-public). Needs jq, and gh (GitHub's parts) or az (Azure's; it installs its
# artifact-signing extension on first use). Docs: Microsoft Learn's "Assign roles in Artifact Signing", "Set up signing
# integrations to use Artifact Signing", "az artifact-signing", "Create a trust relationship between an app and an
# external identity provider" and "Authenticate to Azure from GitHub Actions by OpenID Connect"; GitHub Docs' "REST API
# endpoints for deployment environments", "... for deployment branch policies" and "OpenID Connect reference".
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${REPO:-earendil-works/pi}"
RELEASE=pi-windows-release
PUBLISH=pi-windows-nightly-publish
ACCOUNT="${ARTIFACT_SIGNING_ACCOUNT:-earendilcodesigning}"
PROFILE="${ARTIFACT_SIGNING_PROFILE:-earendil-public}"
WORKFLOW=../../.github/workflows/pi-roam-windows-release.yml
# The identity: one app registration of this name, its service principal, and one federated credential that takes
# GitHub's tokens for jobs in pi-windows-release (the token's `sub` in the repository's default format).
APP_NAME="$REPO $RELEASE"
CREDENTIAL="$RELEASE"
ISSUER=https://token.actions.githubusercontent.com
SUBJECT="repo:$REPO:environment:$RELEASE"
AUDIENCE=api://AzureADTokenExchange
# A built-in role, called Trusted Signing Certificate Profile Signer before; its ID stays.
ROLE_NAME="Artifact Signing Certificate Profile Signer"
ROLE_ID=2837e146-70d7-4cfd-ad55-7efa6464f958

fail() {
	echo "release-setup: $*" >&2
	exit 1
}

environments() {
	oidc_subject || fail "the federated credential's subject would not match (above)"
	main_only "$RELEASE"
	main_only "$PUBLISH"
}

# Fails, saying why, unless GitHub's tokens for an environment's jobs have the subject the federated credential names:
# the default format with the repository's name (immutable subjects, opted into, name its IDs too).
oidc_subject() {
	local template
	template="$(gh api "repos/$REPO/actions/oidc/customization/sub")" || return 1
	if ! jq -e --arg prefix "repo:$REPO" \
		'.use_default and (.use_immutable_subject | not) and (.sub_claim_prefix // $prefix) == $prefix' \
		<<<"$template" >/dev/null; then
		echo "release-setup: $REPO's OIDC subject is not $SUBJECT's format: $template" >&2
		return 1
	fi
}

# Makes environment $1 deploy from the branch main only, or says it does already. Another branch or tag allowed fails.
main_only() {
	local policy policies others
	policy="$(environment_policy "$1")"
	case "$policy" in
		'{"protected_branches":false,"custom_branch_policies":true}')
			echo "$1: deploys from its branch policies only (unchanged)"
			;;
		*)
			gh api -X PUT "repos/$REPO/environments/$1" --input - >/dev/null <<-EOF
				{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
			EOF
			if [ "$policy" = none ]; then echo "$1: created, deploying from its branch policies only"; else
				echo "$1: deploys from its branch policies only (was ${policy/null/any branch})"
			fi
			;;
	esac
	policies="$(branch_policies "$1")"
	if grep -qx "branch main" <<<"$policies"; then echo "$1: branch main (unchanged)"; else
		gh api -X POST "repos/$REPO/environments/$1/deployment-branch-policies" -f name=main -f type=branch >/dev/null
		echo "$1: branch main added"
	fi
	others="$(grep -vx "branch main" <<<"$policies" | paste -sd, - || true)"
	[ -z "$others" ] || fail "$1 also deploys from $others: remove that in the repository's Settings, Environments"
}

# Environment $1's deployment branch policy as GitHub states it (`null`: any branch), `none` when it does not exist.
environment_policy() {
	local pages
	pages="$(gh api --paginate "repos/$REPO/environments?per_page=100")" || exit 1
	jq -rsc --arg name "$1" '[.[].environments[] | select(.name == $name) | .deployment_branch_policy] |
		if length == 0 then "none" else .[0] end' <<<"$pages"
}

# Environment $1's branch policies, a line `<type> <name>` each.
branch_policies() {
	local pages
	pages="$(gh api --paginate "repos/$REPO/environments/$1/deployment-branch-policies?per_page=100")" || exit 1
	jq -rs '.[].branch_policies[] | "\(.type) \(.name)"' <<<"$pages"
}

variables() {
	[ $# = 3 ] || fail "usage: variables <client-id> <tenant-id> <subscription-id>"
	local names=(AZURE_CLIENT_ID AZURE_TENANT_ID AZURE_SUBSCRIPTION_ID) values=("$@") i
	for i in 0 1 2; do
		[[ "${values[i]}" =~ ^[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$ ]] ||
			fail "${names[i]}: ${values[i]} is no GUID"
	done
	for i in 0 1 2; do
		if [ "$(gh variable get "${names[i]}" --env "$RELEASE" --repo "$REPO" 2>/dev/null)" = "${values[i]}" ]; then
			echo "$RELEASE: ${names[i]} = ${values[i]} (unchanged)"
		else
			gh variable set "${names[i]}" --env "$RELEASE" --repo "$REPO" --body "${values[i]}" >/dev/null
			echo "$RELEASE: ${names[i]} = ${values[i]}"
		fi
	done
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
	find_credential
	if [ -z "$credential" ]; then
		az ad app federated-credential create --id "$app_id" -o json --parameters "$(jq -cn \
			--arg name "$CREDENTIAL" --arg issuer "$ISSUER" --arg subject "$SUBJECT" --arg audience "$AUDIENCE" \
			'{ name: $name, issuer: $issuer, subject: $subject, audiences: [$audience] }')" >/dev/null
		echo "  federated credential $CREDENTIAL: created, for $SUBJECT"
	else
		echo "  federated credential $credential: for $SUBJECT (unchanged)"
	fi
	find_assignment
	if [ -z "$assignment" ]; then
		az role assignment create --assignee-object-id "$principal_id" --assignee-principal-type ServicePrincipal \
			--role "$ROLE_ID" --scope "$profile_id" -o json >/dev/null
		echo "  role $ROLE_NAME on $PROFILE: assigned"
	else
		echo "  role $ROLE_NAME on $PROFILE: assigned (unchanged)"
	fi
	cat <<-EOF

		For the repository's admin, from apps/roam-windows (after ci/release-setup.sh environments):
		  ci/release-setup.sh variables $app_id $tenant $subscription
	EOF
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

# The name of the app's federated credential for $SUBJECT into $credential, empty when there is none. One for the
# subject with other audiences, or the name taken by another subject, fails.
find_credential() {
	local credentials
	credentials="$(az ad app federated-credential list --id "$app_id" -o json)"
	credential="$(jq -r --arg issuer "$ISSUER" --arg subject "$SUBJECT" --arg audience "$AUDIENCE" \
		'.[] | select(.issuer == $issuer and .subject == $subject) |
		if .audiences == [$audience] then .name else error("\(.name) has audiences \(.audiences)") end' \
		<<<"$credentials")" || fail "the federated credential for $SUBJECT must have only the audience $AUDIENCE"
	[ -n "$credential" ] || ! jq -e --arg name "$CREDENTIAL" 'any(.[]; .name == $name)' <<<"$credentials" >/dev/null ||
		fail "the app's federated credential $CREDENTIAL is not for $SUBJECT"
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
	oidc_subject && echo "  OIDC subject of $RELEASE's jobs: $SUBJECT"
	local environment policy variables
	for environment in "$RELEASE" "$PUBLISH"; do
		policy="$(environment_policy "$environment")"
		case "$policy" in
			none) echo "  $environment: missing" && continue ;;
			null) echo "  $environment: deploys from any branch" ;;
			*) echo "  $environment: deploys from $(branch_policies "$environment" | paste -sd, -)" ;;
		esac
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
	find_credential
	echo "  federated credential for $SUBJECT: ${credential:-missing}"
	find_assignment
	if [ -n "$assignment" ]; then echo "  role $ROLE_NAME on $PROFILE: assigned"; else
		echo "  role $ROLE_NAME on $PROFILE: missing"
	fi
}

case "${1:-}" in
	environments) environments ;;
	variables) variables "${@:2}" ;;
	azure) azure ;;
	status) status ;;
	*)
		awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"
		exit 1
		;;
esac
