# herdr-callbar

**English** · [한국어](README.ko.md)

Makes [herdr-app](https://github.com/herdrdev/herdr-app) read like a desktop chat app. Three things that go together:

- **The `quiet` layout** shows an agent's terminal as a conversation you can read, with real tables, pictures, colored code, changed files and a card for each permission it asks for.
- **Calls** let you **talk** to the coding agents that are running. The voice is the live voice of your ChatGPT plan. Sign in once in your browser, and no other program is needed.
- **Themes**: the dark `quiet-night` and the light `quiet-day`.

It reads Claude Code, Codex, Antigravity, OpenCode, Muse Code, Pi, Freehand, Hermes, Cursor, GitHub Copilot, Grok and Kimi, on this computer and on another machine that Herdr is connected to ([how each was tried](#agents-it-can-read)). Calls work with any agent that reports its status to Herdr.

> Unofficial and still experimental. It is not made by, affiliated with, endorsed by or sponsored by Herdr, OpenAI, Anthropic, Google or the makers of the other agents. ChatGPT and Codex are trademarks of OpenAI, Claude of Anthropic, and Antigravity of Google; the other names belong to their makers. They appear here only to say what this works with.

![The dark look: a conversation with a table](docs/quiet-dark.png)

| On a call, in the light look | An agent on another machine asks for permission |
|---|---|
| ![The light look: code, a picture, and the call on top](docs/quiet-light.png) | ![A permission card and a to-do list](docs/quiet-ask.png) |

The pictures are the real herdr-app (on Linux) with made-up conversations. Fonts look a little different on a Mac. Herdr draws the small marks beside the agents' names; there are no logo files in this repository.

## What you need

- herdr-app and herdr-core (made for the commands of herdr-core 0.1.23)
- Python 3.9 or newer, and no other packages
- macOS or Linux. For calls without a browser window on a Mac, Apple's developer tools as well. If you use `git` or Homebrew you most likely have them; if not, run `xcode-select --install`.
- For calls only: a ChatGPT plan. You sign in from the call bar, which is [unofficial](#unofficial-calls-without-codex), or Callbar uses the Codex program that you are signed in to.

The layout and the themes need neither. Nothing has to be installed on the other machine: if Herdr shows its agents, you are set. OpenCode, Hermes and Cursor keep their conversations in a database, so for those it needs `sqlite3` or Python 3, which most machines have. A machine with Windows needs neither: there the PowerShell that Windows brings along does it all. That part was tried on Windows with made-up conversations, not with real agents yet.

## Install

```sh
git clone https://github.com/human30/herdr-callbar ~/herdr-callbar
~/herdr-callbar/install
```

Open herdr-app at least once before you run it. At the end it says what a call still needs. To check that again later, without using your plan:

```sh
python3 ~/.local/share/herdr-callbar/callbar.py check
```

Update:

```sh
git -C ~/herdr-callbar pull
~/herdr-callbar/install
```

Remove (your settings stay in `~/.config/herdr-callbar`, and a sign-in that you made from the call bar ends). If you are in the `quiet` layout, go back to `Herdr's own look` first.

```sh
~/herdr-callbar/install --remove
```

The installer only copies files and changes none of Herdr's settings. On a Mac it also builds a small app without a window (`Callbar.app` in `~/.local/share/herdr-callbar`) that carries the sound of a call. Its source is one file, [`helper/callbar/mac/sound.m`](helper/callbar/mac/sound.m). They go to `mods/callbar`, `mods/quiet`, `layouts` and `themes` in `~/.config/herdr-app`, and to `~/.local/share/herdr-callbar`. An update writes over changes you made to these files, so keep a layout of your own under another name.

## The layout

On a Mac, pick `quiet` in the menu **View > Layout**. Anywhere, pick `Layout: Quiet` in the command palette (Cmd+Shift+P on a Mac, Ctrl+Shift+P on Linux), or run this while Herdr is open. The theme changes with it.

```sh
herdr-app do layout.switch --name quiet
```

To go back, press `Herdr's own look` at the bottom left, or pick `main` in the same places.

| Where | What it does |
|---|---|
| Left | Your conversations by project, and which are working, waiting for you or done. One on another machine has that machine's name |
| `New chat` | Pick the machine (this computer, or any that Herdr is connected to), then the folder on it, then a plain terminal or one of the agents installed there. A machine that is offline says so, and a slow one keeps nothing else waiting |
| Right-click on a conversation | Rename it, pin it to the top, start the same agent once more in the same place, turn between chat and terminal, stop what it does, copy what was said or its folder's path, close it. The name and the pin are Herdr's own, so its other views show them too. Closing ends the agent, and asks first while it works; the agent's own record of the conversation stays |
| Middle | The conversation, as wide as the window allows. Tool work is folded to one line; press it for the commands, the output and the changed lines. Press a picture to enlarge it |
| Permission card | The choices exactly as they stand on the agent's screen. If the question changes while you press, nothing is sent and you see the new one |
| Box | Enter sends, Shift+Enter starts a new line. Attach files with `+` or by dropping them, and pictures by pasting. The phone starts a call |
| Rings in the box | How much of your plan and of the model's context is used. See [below](#how-much-is-used) |
| `/btw` and a question | Opens a chat beside the conversation, for a question on the way. See [below](#a-question-on-the-way) |
| Top right | `Terminal` shows the live terminal. The button beside it opens Herdr's changes and files |

Conversations are drawn from the records the agents keep themselves. They are read and never changed. From another machine they come through Herdr's own connection, and they go nowhere else. Pictures in a conversation are copied to `~/.config/herdr-app/data/quiet`, because Herdr only draws files from its own folder, and are deleted after a week.

### How much is used

Two small rings stand at the right of the box. They fill up as more is used, and turn yellow from 80% and red from 95%. Rest the pointer on one for the details.

![The card over the ring of a plan](docs/quiet-rings.png)

- **The double ring is your plan**: the weekly limit outside, the 5-hour limit inside. The card lists each limit, how much of it is used and when it starts anew.
- **The single ring is the context**: how much of what the model can hold this conversation takes up.
- A ring only shows where its agent tells the numbers. If you use an API key, there is no plan to show.

| Agent | Plan | Context |
|---|---|---|
| Claude Code, Codex | Yes. Tried with the real programs on Linux and a made-up account | Yes |
| Antigravity, Muse Code | Yes, in versions that have a `usage` command. Written from what is published about them, not run | Yes. How much Gemini holds in Antigravity is a guess, and the card says so |
| Pi, Grok, Hermes, Kimi, OpenCode, Freehand | No | Yes, from the line on their own screen |
| GitHub Copilot, Cursor | No | No |

The agent's own program is asked for the plan, on the machine where the conversation runs: at most every five minutes, and sooner after an answer or when you look. That is the same as `/usage`. No model answers, so it uses nothing of your plan, and your sign-in stays with that program.

### A question on the way

Type `/btw` and a question (or `/side`) in the box, also while the agent works. The question and its answer show in a pane of their own on the left, and the conversation goes on undisturbed beside it.

![A side chat open beside the conversation](docs/quiet-btw.png)

- Ask as many more questions there as you like. The agent knows all that was said in the conversation up to then.
- Nothing said there goes into the conversation, and the first agent never hears of it.
- `×` closes it at any time, even in the middle of an answer. The button beside it moves the pane to the other side, and it stays there. In a narrow window the pane takes the whole page until you close it.
- It works the same with every agent in the list below, whether or not that agent has a `/btw` of its own. Typed in the terminal, `/btw` still does what the agent makes of it.

What happens behind it: a second one of the same agent starts in the same folder, in a terminal without a tab. So it uses your plan like any other conversation, and its record stays in the agent's own history. It is told to only answer, and to change nothing unless you ask it to there. Where it needs a permission, it asks in the pane.

| Agent | What the second one knows |
|---|---|
| Claude Code, Codex, OpenCode, Pi, Grok | Everything: it goes on in a copy of the conversation. Tried with the real programs on Linux, with a made-up model |
| Antigravity | The same. Written from its documentation, not run |
| Hermes, Kimi, Freehand, Muse Code, GitHub Copilot, Cursor | What was said: a fresh one is given the last 20,000 letters of the conversation, without the output of tools. Tried with the real Hermes 0.19 and Kimi |

If a copy can't be made, a fresh one is told instead.

### Agents it can read

| Agent | How it was tried |
|---|---|
| OpenCode 1 and 2, Codex 0.180, Grok, Kimi, Hermes 0.19 | The real programs on Linux, with a made-up model: reading while it runs, sending, and answering what they ask |
| Freehand, Pi | The same, but these two ask for no permission |
| Claude Code, Antigravity, Muse Code | The real programs, seen working on a Mac |
| Hermes 1 | Not run. Written from its source, and tried with made-up conversations |
| GitHub Copilot | Not run. Written from the event types GitHub publishes for it, and tried with made-up conversations |
| Cursor | Not run. Written from what open readers of its records found out, and tried with made-up conversations |

Any other agent shows as a terminal. Where an agent leaves no sure sign of which conversation is open, it is the one whose words stand on its screen. Without a match the page says that it found none and offers the terminal.

## Calls

1. In the `quiet` layout, press the phone in the box. The call shows at the top while it lasts.
   - If it says that you have to sign in, press `Sign in`. OpenAI's page opens in your browser and says Codex ([why, and what it means](#unofficial-calls-without-codex)). Sign in there, go back to Herdr and press the phone again. This is needed once.
   - The first time, macOS asks whether Callbar may use the microphone. Allow it, and from then on no window opens.
   - On Linux a browser tab carries the sound: allow the microphone and leave the tab open. A Mac does the same when the app can't be built or started, and the bar says why.
2. Just talk. After about 1.4 seconds of silence, your words go to the agent you are looking at.
3. When the agent is done, you hear the result.

| Do this | And this happens |
|---|---|
| Click another agent | You talk to that one |
| "Ask Codex to run the tests" | Goes to the agent you named |
| "Stop" | It stops what it is doing |
| "Allow", "no", "number two" | Answers what the agent asked |
| "End the call", or press the phone | Ends the call. The agent keeps working |

In Herdr's own look the call bar does not show up by itself (as of 0.1.21). To have it in a layout of your own, give it a place in that `layouts/*.json`. There it also has a button to pick the agent.

```json
{ "id": "callbar", "type": "block", "size": { "px": 52 }, "content": { "mod": "callbar" } }
```

For keyboard shortcuts, add them to `~/.config/herdr-app/keys.json` yourself.

```json
{ "global": { "ctrl-shift-space": "callbar.toggle", "ctrl-shift-m": "callbar.mute" } }
```

### Two ways to ChatGPT

A call takes the first of these that works. There is nothing to set.

| | 1. Your own sign-in for Callbar | 2. Codex |
|---|---|---|
| What you need | Nothing but a browser | The Codex program, signed in **with ChatGPT** (`codex login`) |
| Whose way it is | [**Unofficial**](#unofficial-calls-without-codex) | OpenAI's own program. Its live voice is marked experimental |
| When it is used | Once you have signed in with the button on the call bar | When you haven't. So if Codex is signed in already, calls just go through it |
| Who keeps the sign-in | Callbar, in `~/.config/herdr-callbar/sign-in.json`, which only you can read | Codex |

Codex is looked for on your `PATH`, in the usual places, and where Xcode keeps the one it installs for itself. If it is too old for calls, the bar says so and shows the button to sign in.

The same from a terminal. `sign-out` ends the sign-in at OpenAI too, and calls go through Codex again if you have it.

```sh
python3 ~/.local/share/herdr-callbar/callbar.py sign-in
python3 ~/.local/share/herdr-callbar/callbar.py sign-out
```

### Unofficial: calls without Codex

> [!WARNING]
> If you sign in from the call bar, Callbar calls the servers behind Codex directly. **OpenAI doesn't document or support that, and it can stop working any day.** You use it at your own risk.

- **What it does.** OpenAI's page says Codex, because this sign-in uses the Codex program's public client ID. After that, Callbar asks `chatgpt.com/backend-api` for the call and for what is left of your plan. The requests are written after [Codex's public source](https://github.com/openai/codex), and each one says that it comes from `herdr-callbar`. A Codex sign-in that is already on your computer is neither read nor copied.
- **Why it is there.** OpenAI's documented sign-in for other apps [doesn't take sound](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations), so it can't make calls.
- **OpenAI hasn't allowed it.** It tells apps that use its documented sign-in [not to call these addresses](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference), which is why this is a sign-in of another kind. No OpenAI page known to this project permits it (checked on 2027-01-02). OpenAI may count it as breaking its [terms](https://openai.com/policies/row-terms-of-use/) and could restrict your account. Don't use an account you can't afford to lose.
- **If it stops working,** sign in to the Codex program with ChatGPT. Calls then go through that. The layout and the themes don't depend on either.
- **If you don't want it,** sign in to Codex instead of pressing `Sign in`. If you did already, run `sign-out` above.

### What it holds to

- **Only your words allow anything.** When an agent asks for permission, the voice reads it out and waits. It never decides for you, and asks again when it did not understand. If the question changed in the meantime, your answer is not sent and you hear the new question.
- **"Done" only when Herdr has seen it.** The voice does not guess.
- **Your words as you said them.** The agent gets what you said, not the voice's version. Only where the meaning lies elsewhere, as with "that one", the voice adds what it understood.
- **A dropped call is picked up again**, up to three times in three minutes, and goes on where it was.

## Themes

The `quiet` layout picks its themes itself. To use them elsewhere, pick `quiet-night` and `quiet-day` once each in Herdr's settings, or run this while Herdr is open. Herdr keeps a dark and a light theme and follows your computer.

```sh
herdr-app do app.theme --name quiet-night
herdr-app do app.theme --name quiet-day
```

Blue is working, yellow is waiting for you, green is done and red is trouble. The colors also stay apart for color-blind eyes, and the call bar always says it in words too.

## Cost and limits

- Calls use the limits of your ChatGPT plan: about $0.05 worth a minute, by OpenAI's documentation (December 2026). The call bar in a layout of your own shows what is left.
- No call starts when the limit is used up, and none goes through a Codex that is signed in with an API key. Extra credits are not touched unless you turn on `allow_credits`.
- A call ends after 5 quiet minutes (20 while the agent works), and after 60 minutes at the latest.
- What the agents themselves cost stays the same.

## What goes where

- On a call, your voice, what you said, and the agent's answers and questions go to OpenAI. If an answer holds a secret, that goes too. Nothing that looks like a password is filtered out.
- The helper listens on this computer only (`127.0.0.1:47615`), and nobody gets in without the secret in its address.
- Your password is typed on OpenAI's page only. If you sign in from the call bar, the tokens that OpenAI gives for it stay in one file that only you can read, and go to `auth.openai.com` and `chatgpt.com` only. They are never logged or shown.
- A call is not written to a file. What was passed to an agent stays in that agent's own record.
- The layout alone sends nothing to anyone but your agents.

## Settings

Make `~/.config/herdr-callbar/config.json` if you want any of these, and run `install` again after a change.

| Name | Meaning | Default |
|---|---|---|
| `language` | `ko` or `en` | your computer's |
| `browser` | The browser for the sound, such as `Google Chrome`. On a Mac this replaces the app without a window | the app on a Mac, else your default browser |
| `instructions` | A wish for the voice, such as `"speak more slowly"` | none |
| `tell_agent` | Whether a call's first request carries a note that it was spoken | `true` |
| `idle_minutes`, `max_minutes` | When a quiet call ends, and the longest call | `5`, `60` |
| `allow_credits` | Whether to use credits you bought once the plan's limit is used up | `false` |
| `codex`, `hc` | Where these programs are | found by themselves |
| `port` | The helper's port | `47615` |
| `engine` | The voice | `chatgpt` |

## Good to know

- Live voice is still **experimental** in Codex, and [unofficial](#unofficial-calls-without-codex) without it. If calls suddenly stop working, look there first.
- **Tested:** the layout in the real herdr-app 0.1.21 on Linux, with made-up conversations and with the real programs [named above](#agents-it-can-read); calls with a made-up ChatGPT and a made-up Herdr, and through a browser tab also on a Mac with a real ChatGPT plan. **Not tried yet:** signing in from the call bar with a real ChatGPT account, the app without a window with a real ChatGPT plan, and a real remote machine.
- If an agent changes how it writes its record, its conversation may not show. The terminal still does.
- Of a long conversation only the end is read: the last 3 MB, or the last few hundred messages from a database. Code blocks can't be selected with the mouse; use `Copy`.
- Questions with several answers, or with text to type, can't be answered by voice. Answer them on the screen.
- OpenCode 1, Freehand, Cursor and older versions of Hermes don't report their status to Herdr. The layout reads it from their screens. On a call you can talk to them, but the call doesn't know when they are done.
- When a browser tab carries the sound, closing it ends the call.
- If you said no to the microphone, turn Callbar on in **System Settings > Privacy & Security > Microphone**. After an update that changes the app's source, macOS asks once more.

If something does not work, look at `~/.config/herdr-callbar/helper.log`. If the bar or the layout does not show, `herdr-app check ~/.config/herdr-app/mods/callbar` (or `mods/quiet`) says why.

## How it is made

```
microphone, speaker ── app without a window (Mac) or browser tab ═(WebRTC)═ ChatGPT live voice
                           │                                                    ║
Herdr's call bar ───── helper (Python) ──────── your own sign-in, or codex app-server
                           │
                          hc ───── t7 (this computer), vps/t7 (another machine)
```

The live voice only hands requests to the helper. With Codex, Codex's own turn on such a request is stopped at once. So the work is always done by the agent you picked. Without Codex, the page passes on what ChatGPT says on the call's data channel. All that is unofficial is in [`without_codex.py`](helper/callbar/engines/without_codex.py) and [`sign_in.py`](helper/callbar/sign_in.py).

The voice can be swapped. [`helper/callbar/engines`](helper/callbar/engines/__init__.py) says what one has to be able to do. So far there is only `chatgpt`.

Tests that need neither Codex nor a browser, only Python 3.9 or newer and Node 24. They talk to made-up agents and a made-up ChatGPT on this computer and open nothing:

```sh
cd tests
python3 -m unittest test_call test_page test_bar test_themes test_without_codex
node --test chat.mjs
```

All of them, as [CI](.github/workflows/ci.yml) runs them on Linux and on a Mac:

```sh
npm install -g @openai/codex@0.180.0    # Needed. It talks to a made-up ChatGPT, so no sign-in is used
python3 -m unittest discover -s tests
npm install -g playwright-core@1.63.0   # Only for the sound, which opens the Chrome that is installed
cd tests && CALLBAR_SOUND=1 python3 -m unittest test_sound
```

The sound is only tested with `CALLBAR_SOUND` set. On a Mac, `test_install` and `test_sound` also build the app without a window, which takes the Xcode command line tools. `test_windows` is skipped without PowerShell.

To look at the layout:

```sh
tests/stage/open "$(command -v herdr-app)" /tmp/stage dark ask en  # Opens the layout on made-up conversations and leaves your settings alone
```

How to find and read the agents' records comes from [herdr-chat](https://github.com/naruse/herdr-chat) and [herdr-chat-plus](https://github.com/AIPIXZ/herdr-chat-plus) (MIT). One file of theirs, slightly changed, is in [`mods/quiet/from-herdr-chat`](mods/quiet/from-herdr-chat) with its license. The look and the icons are new, and no fonts or logo files of others are included.

Each agent has a small file of its own in [`mods/quiet/agents`](mods/quiet/agents), and [`index.js`](mods/quiet/agents/index.js) there says what one has to hold. How Muse Code and the Cursor CLI write their records was learned from [shepherd](https://github.com/finik/shepherd), [doubleagent](https://github.com/seanthegeek/doubleagent), [txcript](https://crates.io/crates/txcript) and [agento11y](https://github.com/grafana/agento11y), without taking code from them.

The code that signs in and talks to Codex and ChatGPT comes from [is-chatgpt-mcp](https://github.com/human30/is-chatgpt-mcp). Ways to smooth a call, such as how long to wait before you are done talking, were learned from reading [Hermes Agent](https://github.com/NousResearch/hermes-agent) (MIT), without taking code from it.

[MIT license](LICENSE).
