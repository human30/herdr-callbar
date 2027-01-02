import lang from "./lang.js";

const KO = {
  call: "말로 시키기", hint: "누르면 ChatGPT 구독으로 통화해요",
  starting: "연결하고 있어요…", rejoining: "끊겨서 다시 잇고 있어요…", listening: "듣고 있어요. 말해 보세요.",
  muted: "마이크가 꺼져 있어요", me: "나", nobody: "에이전트를 골라 주세요", noHelper: "Callbar 도우미를 켜지 못했어요. {0}",
  sending: "전하는 중", working: "일하는 중", blocked: "대답을 기다려요", done: "끝남", idle: "쉬는 중",
  yes: "허락", no: "거절", signIn: "로그인", signing_in: "로그인 화면을 여는 중이에요…", follow: "지금 보고 있는 에이전트", dismiss: "닫기", left: "한도 {0}% 남음", min: "{0}분째", none: "상태를 알리는 에이전트가 없어요",
};
const EN = {
  call: "Talk to it", hint: "Starts a call on your ChatGPT plan",
  starting: "Connecting…", rejoining: "The line dropped. Dialling again…", listening: "Listening. Go ahead.",
  muted: "Your microphone is off", me: "You", nobody: "Pick an agent", noHelper: "Callbar's helper did not start. {0}",
  sending: "Sending", working: "Working", blocked: "Waits for your answer", done: "Done", idle: "Idle",
  yes: "Allow", no: "Deny", signIn: "Sign in", signing_in: "Opening the sign-in page…", follow: "Whichever agent I am looking at", dismiss: "Close", left: "{0}% of the plan left", min: "{0} min", none: "No agent reports a status",
};

/** @type {Record<string, string>} */
const words = lang === "en" ? EN : KO;
/** @type {(key: string, value?: string | number) => string} */
export const say = (key, value = "") => words[key].replace("{0}", String(value)).trim();
