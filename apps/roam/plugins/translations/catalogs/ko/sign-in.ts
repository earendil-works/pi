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
		linkUsed: "이미 사용되었거나 만료된 링크입니다.",
		stillSignedIn: (name: string) => `이미 ${name}(으)로 로그인되어 있습니다.`,
		nextTime: (address: string) => `다음부터는 ${address}에서 Pi를 여세요. 이 브라우저는 로그인 상태가 유지됩니다.`,
		continueToPi: "Pi로 계속",
		yourName: "내 이름",
		yourNameHint: "여기 있는 다른 사용자에게 보이는 이름입니다.",
		join: "참여",
		refusedInvalid: "이 링크는 이미 사용되었거나 유효한 초대 링크가 아닙니다.",
		refusedExpired: "만료된 링크입니다. 링크를 보낸 사람에게 새 링크를 요청하세요.",
		refusedGone: "이 링크가 가리키는 위치가 더 이상 없습니다.",
		refusedInviter:
			"이 링크를 만든 사람은 더 이상 이곳에 사용자를 초대할 수 없습니다. 그곳의 다른 사람에게 새 링크를 요청하세요.",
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
			"일회용 링크로 이 기기의 다른 브라우저 하나만 내 계정으로 로그인시킬 수 있습니다. 이 Pi에는 다른 기기가 접속할 수 있는 호스트 이름이 없습니다.",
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
			"로그인 링크에는 이 Pi 자체의 주소가 필요한데, 이 페이지는 릴레이를 거쳐 열렸습니다. Pi에 공개 주소를 지정하거나 Pi가 실행되는 곳에서 링크를 만드세요.",
		linkNotHere: "여기에서는 로그인 링크를 만들 수 없습니다. 브라우저에서 Pi를 열고 만드세요.",
		homeScreen: "홈 화면",
		homeTitle: "홈 화면에 Pi 추가",
		homeText: "Pi에 전용 아이콘이 생기고 브라우저 없이 열립니다. 처음 열 때 내 계정으로 자동 로그인됩니다.",
		homeShow: "방법 보기",
		homeShare: "공유(••• 안, iOS 27에서는 주소창의 ≡ 안)를 탭한 다음, 더 보기가 있으면 탭하세요.",
		homeAdd: "홈 화면에 추가를 탭하세요. 아래로 스크롤해야 할 수 있습니다.",
		homeConfirm: "웹 앱으로 열기를 켜 둔 채 추가를 탭하세요.",
		homeOpenSoon: "그런 다음 자동으로 로그인되도록 하루 안에 새 아이콘에서 Pi를 여세요.",
		homeOpenOnceMore: "그런 다음 새 아이콘에서 Pi를 여세요. 한 번 더 로그인해야 합니다.",
		homeOldIcon: "이전 Pi 아이콘에서 로그인을 요구하면 그 아이콘은 삭제해도 됩니다.",
		homeSignInFirst: "먼저 이 브라우저에서 Pi에 로그인하세요",
		homeSignInFirstText:
			"Pi에 로그인되어 있는 곳에서 내 설정의 다른 기기에서 로그인을 열고, 그 링크를 여기에서 여세요. 그런 다음 홈 화면에 Pi를 추가하세요.",
		homeSignInFirstOwner: "Pi가 실행되는 컴퓨터에서는 pi-roam login 명령으로도 이런 링크를 만들 수 있습니다.",
		homeElsewhere: "iPhone이나 iPad에서 이 페이지를 여세요",
		homeElsewhereText: "그 기기의 홈 화면에 Pi를 추가합니다.",
		homeFailed: "Pi가 응답하지 않았습니다",
		tryAgain: "다시 시도",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
