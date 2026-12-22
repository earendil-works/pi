// Korean catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "ko",
	messages: {
		owner: "소유자 링크",
		invite: "초대 링크",
		link: "로그인 링크",
		signingIn: "로그인 중…",
		linkUsed: "이미 사용되었거나 만료된 링크입니다. 로그인하려면 새 링크를 받으세요.",
		stillSignedIn: (name: string) => `이미 ${name}(으)로 로그인되어 있습니다.`,
		nextTime: (address: string) => `다음부터는 ${address}에서 Pi를 여세요. 이 브라우저는 로그인 상태가 유지됩니다.`,
		continueToPi: "Pi로 계속",
		yourName: "내 이름",
		yourNameHint: "여기 있는 다른 사용자에게 이 이름이 보입니다.",
		join: "참여",
		refusedInvalid:
			"이 링크는 이미 사용되었거나 유효한 초대 링크가 아닙니다. 링크를 보낸 사람에게 새 링크를 요청하세요.",
		refusedExpired: "만료된 링크입니다. 링크를 보낸 사람에게 새 링크를 요청하세요.",
		refusedGone: "이 링크가 가리키는 위치가 더 이상 없습니다.",
		refusedInviter:
			"이 링크를 만든 사람은 더 이상 이곳에 사용자를 초대할 수 없습니다. 다른 사람에게 새 링크를 요청하세요.",
		refusedGroupGone: "이 링크로 추가될 그룹이 더 이상 없습니다. 링크를 보낸 사람에게 새 링크를 요청하세요.",
		linkFailed: "문제가 발생했습니다. 페이지를 새로 고쳐 다시 시도하세요.",
		ownerNotSignedOut: "소유자는 여기서 로그아웃할 수 없습니다.",
		noAccess: (owner: string) => `이 Pi에 접근할 권한이 없습니다. ${owner}에게 공유를 요청하세요.`,
		relayedSignInFailed: "이 Pi에 로그인하지 못했습니다. 새로 고쳐 다시 시도하세요.",
		signInAnotherDevice: "다른 기기에서 로그인",
		signInAnotherBrowser: "이 기기의 다른 브라우저에서 로그인",
		deviceLinkHint:
			"일회용 링크로 다른 브라우저나 기기 하나를 내 계정으로 로그인시킬 수 있습니다. 그 기기에서 링크를 열거나 QR 코드를 스캔하세요.",
		deviceLinkHere:
			"일회용 링크로 이 기기의 다른 브라우저 하나를 내 계정으로 로그인시킵니다. 이 Pi에는 다른 기기가 접속할 수 있는 호스트 이름이 없으므로 다른 기기에서는 링크를 열 수 없습니다.",
		newDeviceLink: "새 링크 만들기",
		deviceLinkOpen: (until: number) =>
			`${formatTime(until, UNTIL)} 전에 다른 기기에서 이 링크를 여세요. 링크는 한 번만 작동하며, 새 링크를 만들면 대체됩니다.`,
		deviceLinkLabel: "로그인 링크",
		deviceLinkQr: "로그인 링크 QR 코드",
		deviceLinkOpenHere: (until: number) =>
			`${formatTime(until, UNTIL)} 전에 이 기기의 다른 브라우저에서 이 링크를 여세요. 링크는 한 번만 작동하며, 새 링크를 만들면 대체됩니다.`,
		deviceLinkExpired: "링크가 만료되었습니다. 새 링크를 만드세요.",
		copy: "복사",
		linkNoAddress:
			"이 페이지는 릴레이를 거쳐 Pi에 연결되었는데, 로그인 링크에는 이 Pi 자체의 주소가 필요합니다. 전역 → 공개 주소에서 호스트 이름을 추가하거나 Pi가 실행되는 컴퓨터에서 링크를 만드세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
