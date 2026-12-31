import lang from "./lang.js";

const KO = {
  // Around the page
  newChat: "새 대화", settings: "설정", oldLook: "원래 화면", thisMac: "이 컴퓨터",
  chat: "대화", terminal: "터미널", files: "파일과 변경", noAgents: "아직 에이전트가 없어요",
  fold: "사이드바 접기", unfold: "사이드바 펴기",
  working: "일하는 중", blocked: "답을 기다려요", done: "끝났어요",
  now: "방금", min: "{0}분", hour: "{0}시간", day: "{0}일",
  pinned: "고정",
  // Starting one
  machine: "노드", folder: "폴더", home: "홈 폴더", otherFolder: "다른 폴더…", folderPath: "폴더 경로 (예: ~/work/app)", noFolder: "그 폴더를 찾지 못했어요",
  offline: "연결 안 됨", connecting: "연결 중", lost: "지금은 {0}에 연결되어 있지 않아요",
  looking: "설치된 에이전트를 찾고 있어요…", slow: "{0}의 답이 늦어요. 터미널은 바로 열 수 있어요", noneInstalled: "여기에는 설치된 에이전트가 없어요",
  notLooked: "설치된 에이전트를 확인하지 못했어요", lookAgain: "다시 찾기",
  // A right click on one
  rename: "이름 바꾸기", pin: "위에 고정", unpin: "고정 풀기", again: "같은 곳에서 새 대화", againShell: "같은 곳에서 새 터미널",
  openChat: "채팅으로 보기", stopIt: "하던 일 멈추기", copyChat: "대화 복사", copyFolder: "폴더 경로 복사", close: "닫기",
  name: "이름", nameHint: "비워 두면 원래 이름으로 돌아가요", save: "저장", cancel: "취소", me: "나",
  opening: "여는 중…", stopping: "멈추는 중…",
  closeAsk: "닫을까요?", endsWork: "지금 하던 일이 멈춰요.", endsProgram: "실행 중인 {0}도 끝나요.", endsSpace: "마지막 하나라서 {0} 프로젝트도 목록에서 사라져요. 폴더와 파일은 그대로예요.",
  logStays: "기록은 남아요", logStaysOn: "대화 기록은 {0}에 남아요.",
  // The page
  hello: "무엇을 해 볼까요?", helloHint: "왼쪽에서 대화를 고르거나 새로 시작하세요",
  shell: "여기는 에이전트가 없는 터미널이에요", noLog: "이 대화의 기록을 아직 찾지 못했어요",
  noLogHint: "첫 마디를 보내면 나타나요. 안 나타나면 터미널로 보세요", unknown: "이 에이전트의 기록은 아직 읽을 줄 몰라요",
  loading: "대화를 읽고 있어요…", openTerminal: "터미널로 보기", earlier: "이전 대화 더 보기", cutOff: "더 앞의 대화는 길어서 줄였어요",
  unread: "기록을 읽지 못했어요. {0}", bottom: "맨 아래로",
  // Tools, folded to a line
  read: "파일 {0}개 읽음", search: "{0}번 찾음", edit: "파일 {0}개 고침", run: "명령 {0}개 실행", web: "웹 {0}번 봄",
  agent: "도우미 {0}명 부름", other: "도구 {0}번 씀", failed: "{0}개 실패", thought: "생각한 내용", noOutput: "나온 글이 없어요",
  running: "{0} · {1}", changed: "바뀐 파일 {0}개", plan: "할 일", moreLines: "{0}줄 더",
  took: "{0} 걸렸어요", s: "{0}초", ms: "{0}분 {1}초", hm: "{0}시간 {1}분",
  interrupted: "멈췄어요", compacted: "대화가 길어져서 앞부분을 요약했어요", model_changed: "모델을 {0}(으)로 바꿨어요",
  code: "코드", copy: "복사", copied: "복사했어요", image: "그림을 불러오지 못했어요",
  // Asking
  permission: "{0} 허락을 기다려요", question: "{0} 물어봐요", yes: "허락", no: "거절", other_answer: "다른 답은 터미널에서",
  changedAsk: "그사이 질문이 바뀌었어요. 다시 봐 주세요", stuck: "답이 전해지지 않은 것 같아요. 터미널에서 확인해 주세요",
  // A question on the way
  besideHint: "여기서 나눈 말은 원래 대화에 남지 않아요", besideAsk: "지금까지의 대화를 알고 답해요", besideOpens: "지금까지의 대화를 이어받고 있어요…", besideWrite: "따로 물어보기",
  besideFirst: "대화가 시작된 뒤에 물어볼 수 있어요", besideNot: "btw 대화를 열지 못했어요", besideOver: "이 btw 대화는 끝났어요", swap: "반대쪽으로 옮기기", closeBeside: "btw 닫기",
  // How full it is, and what is left of the plan
  context: "컨텍스트", quota: "요금제 쿼터", planOf: "{0} 요금제 쿼터", used: "{0} 사용", tokens: "{0} 토큰", tokensOf: "{0} / {1} 토큰", guessed: "전체 크기는 짐작한 값이에요",
  weekly: "주간 한도", days: "{0}일 한도", hours: "{0}시간 한도", resets: "{0} 뒤에 초기화돼요", checked: "{0} 전 확인", checkedNow: "방금 확인",
  // Writing
  write: "무엇을 할까요?", attach: "파일 붙이기", send: "보내기", stop: "멈추기", call: "말로 시키기",
  queued: "차례를 기다려요", sending: "보내는 중", notSent: "보내지 못했어요. {0}", answerFirst: "먼저 위의 물음에 답해 주세요",
  notStopped: "아직 멈추지 않았어요", notAttached: "파일을 붙이지 못했어요. {0}",
};
/** @type {Record<string, string>} */
const EN = {
  newChat: "New chat", settings: "Settings", oldLook: "Herdr's own look", thisMac: "This computer",
  chat: "Chat", terminal: "Terminal", files: "Files and changes", noAgents: "No agents yet",
  fold: "Hide the sidebar", unfold: "Show the sidebar",
  working: "Working", blocked: "Waits for you", done: "Done",
  now: "now", min: "{0}m", hour: "{0}h", day: "{0}d",
  pinned: "Pinned",
  machine: "Machine", folder: "Folder", home: "Home folder", otherFolder: "Another folder…", folderPath: "Path, such as ~/work/app", noFolder: "There is no such folder",
  offline: "offline", connecting: "connecting", lost: "{0} is not connected now",
  looking: "Looking for installed agents…", slow: "{0} is slow to answer. A terminal can be opened now", noneInstalled: "No agent is installed here",
  notLooked: "The installed agents could not be checked", lookAgain: "Look again",
  rename: "Rename", pin: "Pin to the top", unpin: "Unpin", again: "New chat here", againShell: "New terminal here",
  openChat: "Show the chat", stopIt: "Stop what it does", copyChat: "Copy the chat", copyFolder: "Copy the folder's path", close: "Close",
  name: "Name", nameHint: "Leave it empty for the name it had", save: "Save", cancel: "Cancel", me: "Me",
  opening: "Opening…", stopping: "Stopping…",
  closeAsk: "Close it?", endsWork: "What it does now stops.", endsProgram: "{0} is running, and ends too.", endsSpace: "It is the last one, so {0} leaves the list too. Its folder and files stay.",
  logStays: "history stays", logStaysOn: "Its history stays on {0}.",
  hello: "What shall we do?", helloHint: "Pick a chat on the left, or start one",
  shell: "A terminal with no agent in it", noLog: "No record of this chat yet",
  noLogHint: "It shows up with the first message. If not, look at the terminal", unknown: "This agent's records can't be read yet",
  loading: "Reading the chat…", openTerminal: "Show the terminal", earlier: "Show earlier messages", cutOff: "Earlier messages are left out",
  unread: "The record could not be read. {0}", bottom: "To the end",
  read: "Read {0} {0|file|files}", search: "Searched {0} {0|time|times}", edit: "Edited {0} {0|file|files}", run: "Ran {0} {0|command|commands}", web: "Looked on the web {0} {0|time|times}",
  agent: "Called {0} {0|helper|helpers}", other: "Used {0} {0|tool|tools}", failed: "{0} failed", thought: "Thoughts", noOutput: "It printed nothing",
  running: "{0} · {1}", changed: "{0} {0|file|files} changed", plan: "To do", moreLines: "{0} more {0|line|lines}",
  took: "Took {0}", s: "{0}s", ms: "{0}m {1}s", hm: "{0}h {1}m",
  interrupted: "Stopped", compacted: "The start of a long chat was summed up", model_changed: "The model is now {0}",
  code: "Code", copy: "Copy", copied: "Copied", image: "The picture did not load",
  permission: "{0} asks to be allowed", question: "{0} has a question", yes: "Allow", no: "Deny", other_answer: "Another answer: in the terminal",
  changedAsk: "The question has changed. Please look again", stuck: "The answer may not have arrived. Check the terminal",
  besideHint: "Nothing said here goes into the main chat", besideAsk: "It knows the chat so far", besideOpens: "Taking over the chat so far…", besideWrite: "Ask on the side",
  besideFirst: "It can be asked once the chat has begun", besideNot: "The side chat did not open", besideOver: "This side chat has ended", swap: "Move to the other side", closeBeside: "Close btw",
  context: "Context", quota: "Plan usage", planOf: "{0} plan usage", used: "{0} used", tokens: "{0} tokens", tokensOf: "{0} of {1} tokens", guessed: "the size is a guess",
  weekly: "Weekly limit", days: "{0}-day limit", hours: "{0}-hour limit", resets: "Resets in {0}", checked: "checked {0} ago", checkedNow: "checked just now",
  write: "What shall we do?", attach: "Attach a file", send: "Send", stop: "Stop", call: "Talk to it",
  queued: "Waiting its turn", sending: "Sending", notSent: "Not sent. {0}", answerFirst: "Answer the question above first",
  notStopped: "It has not stopped yet", notAttached: "The file was not attached. {0}",
};

/** @type {Record<string, string>} */
const words = lang === "en" ? EN : KO;
/** `{0}` is the first value, `{0|file|files}` the word that goes with it.
 * @type {(key: string, ...values: (string | number)[]) => string} */
export const say = (key, ...values) => (words[key] ?? key).replace(/\{(\d)\|(.*?)\|(.*?)\}/g, (_m, n, one, more) => (values[n] === 1 ? one : more))
  .replace(/\{(\d)\}/g, (_m, n) => String(values[n] ?? "")).trim();

/** Picks 이/가 for a name. A name that does not end in Hangul keeps 가, as people read it so. */
export const subject = (name) => {
  if (lang === "en") return name;
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 ? `${name}이` : `${name}가`;
};
export const korean = lang !== "en";

export const spent = (seconds) => seconds < 60 ? say("s", seconds)
  : seconds < 3600 ? say("ms", Math.floor(seconds / 60), seconds % 60) : say("hm", Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60);

export const ago = (ms) => {
  const minutes = Math.floor(ms / 60000);
  return minutes < 1 ? say("now") : minutes < 60 ? say("min", minutes)
    : minutes < 1440 ? say("hour", Math.floor(minutes / 60)) : say("day", Math.floor(minutes / 1440));
};

/** How long it still is until something. */
export const lasts = (ms) => {
  const minutes = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  const some = (name, n) => (n ? [say(name, n)] : []);
  return (days ? [...some("day", days), ...some("hour", hours % 24)] : [...some("hour", hours), ...some("min", minutes % 60)]).join(" ");
};
