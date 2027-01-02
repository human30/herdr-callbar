# herdr-callbar

[English](README.md) · **한국어**

[herdr-app](https://github.com/herdrdev/herdr-app)을 데스크탑 채팅 앱처럼 쓰게 해 줘요. 세 가지가 한 세트예요.

- **화면 `quiet`**: 에이전트의 터미널을 읽기 좋은 대화로 보여 줘요. 표, 그림, 색 입힌 코드, 바뀐 파일, 허락 카드가 제대로 나와요.
- **통화**: 돌고 있는 코딩 에이전트와 **말로** 대화해요. 목소리는 ChatGPT 구독의 라이브 음성이 맡아요. 브라우저에서 한 번 로그인하면 되고, 다른 프로그램은 필요 없어요.
- **테마**: 어두운 `quiet-night`와 밝은 `quiet-day`.

Claude Code, Codex, Antigravity, OpenCode, Muse Code, Pi, Freehand, Hermes, Cursor, GitHub Copilot, Grok, Kimi의 대화를 읽어요. 이 컴퓨터에 있든 herdr에 연결된 원격 기기에 있든 똑같아요 ([저마다 어떻게 확인했는지](#읽을-수-있는-에이전트)). 통화는 herdr에 상태를 알리는 에이전트라면 다 돼요.

> 개인이 만든 비공식 프로젝트이고, 아직 실험 단계예요. Herdr, OpenAI, Anthropic, Google과 다른 에이전트를 만든 곳들이 만들거나 보증하거나 후원하지 않았어요. ChatGPT와 Codex는 OpenAI, Claude는 Anthropic, Antigravity는 Google의 상표이고 다른 이름도 저마다 만든 곳의 것이에요. 무엇과 함께 쓰는지 설명하려고만 적었어요.

![어두운 화면: 표가 들어 있는 대화](docs/quiet-dark-ko.png)

| 밝은 화면에서 통화하면서 | 원격 기기의 에이전트가 허락을 물을 때 |
|---|---|
| ![밝은 화면: 코드와 그림, 위쪽의 통화 막대](docs/quiet-light-ko.png) | ![허락 카드와 할 일](docs/quiet-ask-ko.png) |

지어낸 대화를 진짜 herdr-app(리눅스)에 넣고 찍은 화면이에요. Mac에서는 글꼴이 조금 달라 보여요. 에이전트 이름 옆의 작은 그림은 herdr이 그린 것이고, 이 저장소에 로고 파일은 없어요.

## 준비물

- herdr-app과 herdr-core (herdr-core 0.1.23의 명령에 맞춰 만들었어요)
- 통화에만: ChatGPT 구독. 통화 막대에서 로그인하거나([비공식](#비공식-codex-없이-하는-통화)이에요), 이미 로그인해 둔 Codex 프로그램이 있으면 그걸로 걸어요.
- Python 3.9 이상. 다른 패키지는 필요 없어요.
- macOS나 Linux. Mac에서 창 없이 통화하려면 Apple 개발자 도구도 있어야 해요. `git`이나 Homebrew를 쓰고 있다면 대개 이미 있고, 없으면 `xcode-select --install`로 받아요.

화면과 테마만 쓸 거면 ChatGPT도 Codex도 없어도 돼요.

원격 기기에는 따로 깔 게 없어요. herdr에서 그 기기의 에이전트가 보이면 돼요. OpenCode, Hermes, Cursor는 대화를 데이터베이스에 담아 두어서 `sqlite3`나 Python 3이 있어야 하는데, 대개는 이미 있어요. 윈도우 기기에는 그것도 필요 없어요. 윈도우에 들어 있는 PowerShell로 다 읽어요. 이 부분은 진짜 윈도우에서 지어낸 대화로만 해 봤고, 진짜 에이전트로는 아직이에요.

## 설치

```sh
git clone https://github.com/human30/herdr-callbar ~/herdr-callbar
~/herdr-callbar/install
```

herdr-app을 한 번이라도 연 뒤에 실행해야 해요. 끝나면 통화에 빠진 게 있는지 알려 줘요. 나중에 다시 확인하려면 이렇게 해요. 구독 한도는 쓰지 않아요.

```sh
python3 ~/.local/share/herdr-callbar/callbar.py check
```

업데이트:

```sh
git -C ~/herdr-callbar pull
~/herdr-callbar/install
```

지우기 (설정은 `~/.config/herdr-callbar`에 남고, 통화 막대에서 한 로그인은 끝나요). `quiet` 화면을 쓰고 있었다면 먼저 `원래 화면`으로 돌아가세요.

```sh
~/herdr-callbar/install --remove
```

설치는 파일을 복사할 뿐 herdr의 설정은 바꾸지 않아요. Mac에서는 통화할 때 소리를 맡을 창 없는 작은 앱(`Callbar.app`)도 `~/.local/share/herdr-callbar` 안에 만들어요. 소스는 [`helper/callbar/mac/sound.m`](helper/callbar/mac/sound.m) 한 파일이에요.
들어가는 곳은 `~/.config/herdr-app`의 `mods/callbar`, `mods/quiet`, `layouts`, `themes`와 `~/.local/share/herdr-callbar`예요. 여기 파일을 직접 고쳤다면 업데이트할 때 새 파일로 덮어써요. 고친 화면을 지키려면 다른 이름으로 복사해 두세요.

## 화면

Mac에서는 위쪽 메뉴의 **View > Layout**에서 `quiet`를 골라요. 어디서나 되는 방법은 명령 팔레트(Mac은 Cmd+Shift+P, 리눅스는 Ctrl+Shift+P)에서 `Layout: Quiet`를 고르거나, herdr이 열린 채로 터미널에 이렇게 쓰는 거예요. 테마도 같이 바뀌어요.

```sh
herdr-app do layout.switch --name quiet
```

돌아갈 때는 왼쪽 아래 `원래 화면`을 누르거나, 같은 곳에서 `main`을 골라요.

| 자리 | 하는 일 |
|---|---|
| 왼쪽 | 프로젝트마다 대화를 모아 보여 줘요. 일하는 중, 답을 기다림, 끝남이 보이고 원격이면 기기 이름이 붙어요 |
| `새 대화` | 노드(이 컴퓨터나 herdr에 연결된 다른 기기)를 고르고, 거기 있는 폴더를 고른 다음, 터미널이나 거기 설치된 에이전트를 골라 시작해요. 꺼진 기기는 꺼졌다고 나오고, 답이 늦은 기기 때문에 다른 것이 기다리지 않아요 |
| 대화를 우클릭 | 이름 바꾸기, 위에 고정, 같은 곳에서 같은 에이전트 새로 시작하기, 채팅과 터미널 바꿔 보기, 하던 일 멈추기, 대화나 폴더 경로 복사, 닫기. 이름과 고정은 herdr의 것이라 herdr의 다른 화면에도 똑같이 보여요. 닫으면 에이전트가 끝나고, 일하는 중이면 먼저 물어봐요. 에이전트가 남긴 대화 기록은 그대로예요 |
| 가운데 | 대화예요. 창 너비를 다 써요. 도구를 쓴 내역은 한 줄로 접혀 있고 누르면 명령, 결과, 바뀐 줄이 나와요. 그림을 누르면 커져요 |
| 허락 카드 | 에이전트의 화면에 있는 선택지 그대로예요. 누르는 사이 질문이 바뀌었으면 보내지 않고 새 질문을 보여 줘요 |
| 입력창 | Enter로 보내고 Shift+Enter로 줄을 바꿔요. 파일은 `+`나 끌어 놓기로, 그림은 붙여넣기로 붙여요. 전화 버튼은 통화예요 |
| 입력창의 고리 | 요금제 쿼터와 컨텍스트를 얼마나 썼는지 보여 줘요. [아래](#얼마나-썼는지-보기)에 더 적었어요 |
| `/btw 질문` | 하던 대화 옆에 칸을 하나 열고 따로 물어봐요. [아래](#대화-옆에서-따로-물어보기)에 더 적었어요 |
| 오른쪽 위 | `터미널`을 누르면 살아 있는 터미널이 나와요. 그 옆 단추는 herdr의 변경 내용과 파일이에요 |

대화는 에이전트가 스스로 남기는 기록을 읽어서 그려요. 읽기만 하고 고치지 않아요. 원격이면 herdr의 연결로 그 기기에서 읽어 오고, 다른 곳으로는 보내지 않아요.
대화에 나온 그림은 herdr이 그릴 수 있게 `~/.config/herdr-app/data/quiet`에 복사했다가 일주일 뒤에 지워요.

### 얼마나 썼는지 보기

입력창 오른쪽에 작은 고리가 두 개 있어요. 쓴 만큼 차오르고, 80%부터 노란색, 95%부터 빨간색이 돼요. 마우스를 올리면 자세히 나와요.

![요금제 고리에 마우스를 올렸을 때](docs/quiet-rings-ko.png)

- **두 겹 고리는 요금제 쿼터**예요. 바깥이 주간 한도, 안쪽이 5시간 한도예요. 마우스를 올리면 한도마다 얼마나 썼고 언제 초기화되는지 나와요.
- **한 겹 고리는 컨텍스트**예요. 모델이 담을 수 있는 길이 중에 이 대화가 얼마나 차지하는지 보여 줘요.
- 에이전트가 숫자를 알려 줄 때만 나와요. API 키로 쓰고 있으면 보여 줄 요금제가 없어서 나오지 않아요.

| 에이전트 | 요금제 쿼터 | 컨텍스트 |
|---|---|---|
| Claude Code, Codex | 나와요. 리눅스에서 진짜 프로그램을 가짜 계정에 붙여 해 봤어요 | 나와요 |
| Antigravity, Muse Code | `usage` 명령이 있는 버전이면 나와요. 공개된 형식을 보고 만들었고, 돌려 보지는 못했어요 | 나와요. Antigravity에서 Gemini의 전체 크기는 짐작한 값이고, 카드에도 그렇게 적혀요 |
| Pi, Grok, Hermes, Kimi, OpenCode, Freehand | 안 나와요 | 나와요. 자기 화면에 띄우는 숫자를 읽어요 |
| GitHub Copilot, Cursor | 안 나와요 | 안 나와요 |

쿼터는 대화가 도는 기기에서 그 에이전트의 프로그램에게 직접 물어봐요. 많아야 5분에 한 번이고, 답이 끝났거나 마우스를 올렸을 때는 조금 더 일찍 물어요. `/usage`를 치는 것과 같아요. 모델이 답하는 게 아니라서 한도를 쓰지 않고, 로그인 정보는 그 프로그램만 봐요.

### 대화 옆에서 따로 물어보기

입력창에 `/btw`와 질문을 써서 보내요. `/side`도 똑같고, 에이전트가 일하는 중이어도 돼요. 질문과 답은 왼쪽에 따로 열린 칸에 나오고, 하던 대화는 그 옆에서 그대로 이어져요.

![하던 대화 옆에 열린 btw 칸](docs/quiet-btw-ko.png)

- 그 칸에서 얼마든지 더 주고받을 수 있어요. 그때까지 나눈 대화를 다 알고 답해요.
- 거기서 나눈 말은 원래 대화에 남지 않고, 원래 에이전트는 듣지 못해요.
- `×`를 누르면 언제든 닫혀요. 답하는 중이어도 돼요. 그 옆 단추를 누르면 칸이 반대쪽으로 가고, 다음에도 그쪽에 열려요. 창이 좁으면 닫을 때까지 칸이 화면을 다 써요.
- 아래 목록의 에이전트라면 `/btw`가 원래 있든 없든 똑같이 돼요. 터미널에 직접 친 `/btw`는 그 에이전트가 하던 대로예요.

뒤에서는 같은 에이전트가 같은 폴더에 하나 더 떠요. 탭에는 보이지 않아요. 그래서 여느 대화처럼 구독 한도를 쓰고, 기록도 그 에이전트의 대화 목록에 남아요. 답만 하고, 거기서 부탁하지 않으면 아무것도 고치지 말라고 일러 둬요. 허락이 필요하면 그 칸에서 물어봐요.

| 에이전트 | 무엇을 알고 답하나 |
|---|---|
| Claude Code, Codex, OpenCode, Pi, Grok | 전부 다. 대화의 복사본에서 이어 가요. 리눅스에서 진짜 프로그램을 가짜 모델에 붙여 해 봤어요 |
| Antigravity | 위와 같아요. 공개된 설명서를 보고 만들었고, 돌려 보지는 못했어요 |
| Hermes, Kimi, Freehand, Muse Code, GitHub Copilot, Cursor | 나눈 말. 새로 뜬 에이전트에게 대화의 마지막 2만 자를 들려줘요. 도구가 내놓은 결과는 빠져요. 진짜 Hermes 0.19와 Kimi로 해 봤어요 |

복사본을 만들지 못하면 새로 뜬 에이전트에게 들려주는 쪽으로 해요.

### 읽을 수 있는 에이전트

| 에이전트 | 어떻게 확인했나 |
|---|---|
| OpenCode 1과 2, Codex 0.180, Grok, Kimi, Hermes 0.19 | 리눅스에서 진짜 프로그램을 가짜 모델에 붙여 돌려 봤어요. 도는 동안 읽기, 말 보내기, 물어보는 것에 답하기까지 돼요 |
| Freehand, Pi | 위와 같아요. 다만 이 둘은 허락을 묻지 않아요 |
| Claude Code, Antigravity, Muse Code | 맥에서 진짜 프로그램으로 잘 되는 걸 봤어요 |
| Hermes 1 | 돌려 보지 못했어요. 공개된 소스를 보고 만들어서, 지어낸 대화로 해 봤어요 |
| GitHub Copilot | 돌려 보지 못했어요. GitHub이 공개한 기록 형식을 보고 만들어서, 지어낸 대화로 해 봤어요 |
| Cursor | 돌려 보지 못했어요. 이 기록을 읽는 공개 프로그램들이 알아낸 모양을 보고 만들어서, 지어낸 대화로 해 봤어요 |

다른 에이전트는 터미널로 보여 줘요. 어느 대화가 열려 있는지 확실한 표시가 없으면, 터미널 화면에 보이는 말과 맞는 대화를 골라요. 맞는 게 없으면 못 찾았다고 말하고 터미널로 가는 단추를 보여 줘요.

## 통화하기

1. `quiet` 화면에서 입력창의 전화 버튼을 눌러요. 통화하는 동안 위쪽에 막대가 떠요.
   - 로그인하라고 나오면 `로그인`을 눌러요. 브라우저에 Codex라고 적힌 OpenAI 화면이 열려요([왜 그런지, 무슨 뜻인지](#비공식-codex-없이-하는-통화)). 거기서 로그인하고 herdr로 돌아와 전화 버튼을 다시 누르면 돼요. 한 번만 하면 돼요.
   - 처음에는 macOS가 Callbar가 마이크를 써도 되는지 물어요. 허용하면 그다음부터는 아무 창도 뜨지 않아요.
   - Linux에서는 브라우저 탭이 소리를 맡아요. 마이크를 허용하고 그 탭은 열어 두세요. Mac에서도 앱을 만들거나 켜지 못하면 브라우저가 대신하고, 막대에 이유가 나와요.
2. 그냥 말해요. 말이 끝나고 1.4초쯤 조용하면 지금 보고 있는 에이전트에게 전해요.
3. 에이전트가 일을 마치면 결과를 소리로 알려 줘요.

| 이렇게 하면 | 이렇게 돼요 |
|---|---|
| 다른 에이전트를 클릭 | 그 에이전트와 이야기해요 |
| "코덱스한테 테스트 돌려 달라고 해 줘" | 이름을 부른 에이전트에게 전해요 |
| "멈춰" | 하던 일을 멈춰요 |
| "허락", "거절", "2번" | 에이전트가 물은 것에 답해요 |
| "통화 끝" 또는 전화 버튼 | 통화를 끝내요. 에이전트는 하던 일을 계속해요 |

herdr의 원래 화면에는 통화 막대가 저절로 나오지 않아요(0.1.21 기준). 직접 만든 레이아웃에서 쓰려면 그 `layouts/*.json`에 막대 자리를 넣어요. 이 막대에는 에이전트를 고르는 단추도 있어요.

```json
{ "id": "callbar", "type": "block", "size": { "px": 52 }, "content": { "mod": "callbar" } }
```

단축키를 쓰려면 `~/.config/herdr-app/keys.json`에 직접 넣어요.

```json
{ "global": { "ctrl-shift-space": "callbar.toggle", "ctrl-shift-m": "callbar.mute" } }
```

### ChatGPT에 거는 두 가지 길

아래에서 되는 것을 위부터 골라 써요. 따로 설정할 건 없어요.

| | 1. Callbar에서 직접 한 로그인 | 2. Codex |
|---|---|---|
| 필요한 것 | 브라우저만 | **ChatGPT로** 로그인한 Codex 프로그램 (`codex login`) |
| 어떤 방법인가요 | [**비공식**](#비공식-codex-없이-하는-통화) | OpenAI가 만든 프로그램. 라이브 음성은 실험 기능이에요 |
| 언제 쓰나요 | 통화 막대의 `로그인`으로 로그인해 뒀을 때 | 그 로그인을 안 했을 때. 그래서 Codex에 이미 로그인돼 있으면 바로 그걸로 걸어요 |
| 로그인 보관 | Callbar가 나만 읽을 수 있는 `~/.config/herdr-callbar/sign-in.json`에 해요 | Codex가 해요 |

Codex는 `PATH`와 흔히 깔리는 곳, 그리고 Xcode가 스스로 받아 둔 곳에서 찾아요. 통화가 안 되는 예전 Codex면 막대가 그렇게 알려 주고 로그인 버튼을 보여 줘요.

터미널에서도 할 수 있어요. `sign-out`은 OpenAI 쪽 로그인까지 끝내고, Codex가 있으면 다시 그걸로 걸어요.

```sh
python3 ~/.local/share/herdr-callbar/callbar.py sign-in
python3 ~/.local/share/herdr-callbar/callbar.py sign-out
```

### 비공식: Codex 없이 하는 통화

> [!WARNING]
> 통화 막대에서 로그인하면 Callbar는 Codex가 쓰는 OpenAI 서버를 직접 불러요. **OpenAI가 안내하거나 지원하는 방법이 아니고, 언제든 막힐 수 있어요.** 위험은 쓰는 사람이 져요.

- **무엇을 하나요.** 로그인할 때 OpenAI 화면에 Codex라고 나와요. 이 로그인이 Codex 프로그램의 공개된 앱 ID를 쓰기 때문이에요. 그 뒤로 통화를 걸 때와 남은 한도를 볼 때 `chatgpt.com/backend-api`를 바로 불러요. [Codex의 공개 코드](https://github.com/openai/codex)를 보고 만들었고, 요청마다 `herdr-callbar`에서 왔다고 밝혀요. 내 컴퓨터의 Codex에 이미 있는 로그인은 읽지도 복사하지도 않아요.
- **왜 있나요.** OpenAI가 다른 앱에 열어 준 공식 로그인은 [소리를 받지 않아서](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) 통화를 걸 수 없어요.
- **OpenAI가 허락한 방법이 아니에요.** OpenAI는 공식 로그인을 쓰는 앱에 [이 주소를 부르지 말라고](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) 해요. 그래서 종류가 다른 로그인을 써요. 이 방식을 허락하는 OpenAI 문서는 찾지 못했어요(2027-01-02 확인). OpenAI가 [약관](https://openai.com/policies/row-terms-of-use/)을 어긴 것으로 보고 계정을 제한할 수도 있어요. 잃으면 곤란한 계정으로는 쓰지 마세요.
- **막히면** Codex 프로그램에 ChatGPT로 로그인하세요. 그러면 통화는 그쪽으로 걸어요. 화면과 테마는 어느 쪽과도 상관없이 돼요.
- **쓰고 싶지 않으면** `로그인`을 누르지 말고 Codex에 로그인하세요. 이미 했다면 위의 `sign-out`을 실행하면 돼요.

### 지키는 것

- **허락은 내 말로만.** 에이전트가 허락을 물으면 읽어 주고 기다려요. 목소리가 대신 정하지 않고, 못 알아들으면 다시 물어요. 그사이 질문이 바뀌면 답을 보내지 않고 새 질문을 읽어 줘요.
- **끝났다는 말은 herdr이 확인했을 때만.** 목소리가 스스로 짐작해서 "다 했어요"라고 하지 않아요.
- **내가 한 말 그대로.** 목소리가 고쳐 쓴 문장이 아니라 내 말을 전해요. "그거"처럼 뜻이 화면 밖에 있을 때만 목소리가 이해한 뜻을 덧붙여요.
- **끊기면 다시 걸어요.** 3분 안에 세 번까지 다시 잇고, 하던 이야기를 이어 가요.

## 테마

`quiet` 화면은 테마를 알아서 골라요. 다른 화면에서 쓰려면 herdr의 설정 화면에서 `quiet-night`와 `quiet-day`를 한 번씩 고르거나, herdr이 열린 채로 터미널에 이렇게 써요.
어두운 테마와 밝은 테마가 따로 저장돼서, 컴퓨터의 모드에 따라 바뀌어요.

```sh
herdr-app do app.theme --name quiet-night
herdr-app do app.theme --name quiet-day
```

일하는 중은 파랑, 대답을 기다림은 노랑, 끝남은 초록, 문제는 빨강이에요. 색을 구분하기 어려운 눈에도 갈리도록 골랐고, 막대에는 늘 글자가 함께 나와요.

## 돈과 한도

- ChatGPT 구독 한도를 써요. OpenAI 문서 기준으로 1분에 0.05달러어치쯤이에요(2026년 12월). 직접 만든 레이아웃에 놓은 막대에는 남은 한도도 나와요.
- 한도를 다 쓰면 통화를 시작하지 않고, API 키로 로그인된 Codex로는 걸지 않아요. 추가 크레딧도 쓰지 않아요. 쓰게 하려면 `allow_credits`를 켜야 해요.
- 5분 동안 조용하면 끊어요(에이전트가 일하는 중이면 20분). 한 통화는 길어야 60분이에요.
- 에이전트가 쓰는 비용은 평소와 같아요.

## 무엇이 어디로 가나요

- 목소리, 내가 한 말, 에이전트의 답과 질문이 OpenAI로 가요. 답에 비밀이 있으면 그것도 가요. 비밀번호처럼 보이는 것을 골라내지는 않아요.
- 도우미는 이 컴퓨터 안에서만 열려 있고(`127.0.0.1:47615`), 주소에 든 비밀 값을 모르면 못 들어와요.
- 비밀번호는 OpenAI 화면에만 써요. 통화 막대에서 로그인하면 OpenAI가 주는 토큰을 나만 읽을 수 있는 파일 하나에 두고, `auth.openai.com`과 `chatgpt.com`에만 보내요. 기록에 남기거나 보여 주지 않아요.
- 통화 내용은 파일로 남기지 않아요. 에이전트에게 전한 말은 그 에이전트의 기록에 남아요.

## 설정

`~/.config/herdr-callbar/config.json`을 만들면 돼요. 모두 안 써도 되는 값이에요. 바꾼 뒤에는 `install`을 다시 실행하세요.

| 이름 | 뜻 | 처음 값 |
|---|---|---|
| `language` | `ko` 또는 `en` | 컴퓨터 언어 |
| `browser` | 소리를 맡을 브라우저, 예: `Google Chrome`. Mac에서 쓰면 창 없는 앱 대신 이 브라우저를 써요 | Mac은 창 없는 앱, 나머지는 기본 브라우저 |
| `instructions` | 목소리에게 하는 부탁, 예: `"더 천천히 말해 줘"` | 없음 |
| `tell_agent` | 통화의 첫 요청에 "말로 한 요청"이라는 메모를 붙일지 | `true` |
| `idle_minutes`, `max_minutes` | 조용할 때 끊는 시간, 가장 긴 통화 | `5`, `60` |
| `allow_credits` | 구독 한도를 넘으면 산 크레딧을 쓸지 | `false` |
| `codex`, `hc` | 프로그램이 있는 곳 | 알아서 찾기 |
| `port` | 도우미의 포트 | `47615` |
| `engine` | 음성 엔진 | `chatgpt` |

## 알아 둘 것

- 라이브 음성은 Codex에서도 아직 **실험 기능**이고, Codex 없이 하는 건 [비공식](#비공식-codex-없이-하는-통화)이에요. 통화가 갑자기 안 되면 이것부터 의심하세요.
- 화면은 진짜 herdr-app 0.1.21(리눅스)에서 지어낸 대화와 [위에 적은](#읽을-수-있는-에이전트) 진짜 프로그램으로, 통화는 가짜 ChatGPT와 흉내 낸 herdr로 시험했어요. 브라우저 탭으로 하는 통화는 Mac에서 진짜 구독으로도 됐어요. 창 없는 앱은 GitHub의 Mac에서 가짜 ChatGPT로만 해 봤어요. 통화 막대에서 진짜 ChatGPT 계정으로 로그인하는 것과 진짜 원격 기기는 아직 해 보지 않았어요.
- 에이전트가 기록을 남기는 모양이 바뀌면 대화가 안 보일 수 있어요. 그때도 터미널은 그대로예요.
- 긴 대화는 끝부분만 읽어요. 파일이면 끝에서 3MB, 데이터베이스면 마지막 메시지 몇백 개예요. 코드 블록은 끌어서 고르지 못하고 `복사` 단추로 복사해요.
- 여러 개를 고르거나 글을 써넣는 질문은 말로 답하지 못해요. 화면에서 직접 골라 주세요.
- OpenCode 1, Freehand, Cursor, 예전 Hermes는 herdr에 상태를 알리지 않아서 화면을 보고 알아내요. 통화로는 말을 전할 수 있지만 언제 끝났는지 알 수 없어요.
- 브라우저 탭이 소리를 맡고 있을 때 그 탭을 닫으면 통화도 끊겨요.
- 마이크를 거절했다면 **시스템 설정 > 개인정보 보호 및 보안 > 마이크**에서 Callbar를 켜세요. 앱의 소스가 바뀐 업데이트 뒤에는 macOS가 마이크를 한 번 더 물어요.

안 될 때는 `~/.config/herdr-callbar/helper.log`를 보세요. 막대나 화면이 안 보이면 `herdr-app check ~/.config/herdr-app/mods/callbar`(화면은 `mods/quiet`)가 이유를 알려 줘요.

## 만든 방식

```
마이크, 스피커 ── 창 없는 앱(Mac)이나 브라우저 탭 ═(WebRTC)═ ChatGPT 라이브
                     │                                   ║
herdr 막대 ───── 도우미(Python) ─── 직접 한 로그인이나 codex app-server
                     │
                    hc ───── t7 (이 컴퓨터), vps/t7 (원격)
```

라이브 음성은 요청을 도우미에게 넘기기만 해요. Codex로 걸 때는 넘겨받은 요청에 답하려는 Codex 자신의 차례를 바로 멈춰요. 그래서 일은 늘 고른 에이전트가 해요. Codex 없이 걸 때는 ChatGPT가 통화의 데이터 채널로 하는 말을 소리 맡은 페이지가 도우미에게 전해요. 비공식인 것은 모두 [`without_codex.py`](helper/callbar/engines/without_codex.py)와 [`sign_in.py`](helper/callbar/sign_in.py)에 있어요.

음성 엔진은 바꿔 끼울 수 있어요. 무엇을 할 줄 알아야 하는지는 [`helper/callbar/engines`](helper/callbar/engines/__init__.py)에 적혀 있어요. Muse나 Gemini 라이브도 여기에 맞아요. 아직 들어 있는 건 `chatgpt` 하나예요.

Codex도 브라우저도 필요 없는 시험이에요. Python 3.9 이상과 Node 24만 있으면 돼요. 이 컴퓨터 안에서 지어낸 에이전트, 지어낸 ChatGPT와 이야기하고, 아무것도 띄우지 않아요.

```sh
cd tests
python3 -m unittest test_call test_page test_bar test_themes test_without_codex
node --test chat.mjs
```

[CI](.github/workflows/ci.yml)가 Linux와 Mac에서 돌리는 것처럼 전부 해 보려면:

```sh
npm install -g @openai/codex@0.180.0    # 꼭 필요해요. 지어낸 ChatGPT와 이야기하니 로그인은 쓰지 않아요
python3 -m unittest discover -s tests
npm install -g playwright-core@1.63.0   # 소리 시험에만 필요해요. 깔려 있는 Chrome을 열어요
cd tests && CALLBAR_SOUND=1 python3 -m unittest test_sound
```

소리는 `CALLBAR_SOUND`를 줄 때만 시험해요. Mac에서는 `test_install`과 `test_sound`가 창 없는 앱도 만들어서 Xcode 명령줄 도구가 필요해요. `test_windows`는 PowerShell이 없으면 건너뛰어요.

화면을 띄워 보려면:

```sh
tests/stage/open "$(command -v herdr-app)" /tmp/stage dark ask ko  # 지어낸 대화로 화면을 띄워 봐요. 내 설정은 안 건드려요
```

에이전트의 기록을 찾고 읽는 방법은 [herdr-chat](https://github.com/naruse/herdr-chat)과 [herdr-chat-plus](https://github.com/AIPIXZ/herdr-chat-plus)(MIT)에서 왔어요. 기록을 푸는 코드 한 파일은 조금 고쳐 [`mods/quiet/from-herdr-chat`](mods/quiet/from-herdr-chat)에 라이선스와 함께 두었어요. 화면과 아이콘은 새로 만들었고, 글꼴이나 다른 회사의 로고 파일은 넣지 않았어요.

에이전트마다 작은 파일이 하나씩 [`mods/quiet/agents`](mods/quiet/agents)에 있고, 무엇을 담아야 하는지는 거기 [`index.js`](mods/quiet/agents/index.js)에 적혀 있어요. Muse Code와 Cursor CLI가 기록을 남기는 모양은 [shepherd](https://github.com/finik/shepherd), [doubleagent](https://github.com/seanthegeek/doubleagent), [txcript](https://crates.io/crates/txcript), [agento11y](https://github.com/grafana/agento11y)를 읽고 배웠고, 코드는 가져오지 않았어요.

로그인하고 Codex와 ChatGPT를 다루는 코드는 [is-chatgpt-mcp](https://github.com/human30/is-chatgpt-mcp)에서 가져왔어요. 말이 끝났는지 기다리는 시간처럼 통화를 다듬는 방법은 [Hermes Agent](https://github.com/NousResearch/hermes-agent)(MIT)를 읽고 배웠고, 코드는 가져오지 않았어요.

[MIT 라이선스](LICENSE)예요.
