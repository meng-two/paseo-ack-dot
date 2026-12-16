# paseo-ack-dot

[한국어](README.ko.md)

Keeps an agent's "done" mark in [Paseo](https://paseo.sh) until you acknowledge it, so finished work you have not looked at stays visible.

## Install

```bash
paseo plugin add git:meng-two/paseo-ack-dot
```

Plugins must be enabled on the daemon (**Settings → Plugins → Enable plugins**). Requires Paseo `>=0.21.3`.

## How it works

- An agent's turn completes → it gets an orange dot (background agents are skipped).
- You send that agent a new message → the dot clears.
- You press **확인** (acknowledge) → the dot clears.

## Where it shows

| Place | What |
|---|---|
| Sidebar header | **미확인 완료 (N)** row; opens the list in a modal |
| Workspace row | Badge with the unacknowledged count |
| Composer | **완료 N분 전 · 확인** pill; press to acknowledge |
| Command Center (Ctrl+K) | Open the full list, this workspace's list, or acknowledge this agent |

## Keys

| Key | Action |
|---|---|
| Alt+V / Ctrl+Shift+Space | Toggle the list modal |
| Hold Alt | Peek at the modal; it closes when the pointer leaves it after Alt is released |
| Tab (in modal) | Switch between **미확인 완료** and **모든 탭** (all open agent tabs) |
| 1–9, 0 (in modal) | Open the agent in the row with that number, from the number row or numpad (0 = 10th), then focus its composer |
| Enter (agent tab) | Acknowledge the focused agent from anywhere in its tab, even with an empty composer (Shift+Enter is ignored) |

## Modal

- Grouped by project → workspace → agents in tab order, or flat (**펼쳐 보기**).
- Click a row to open the agent; click a workspace name to open it.
- **전부 확인** acknowledges all, after a confirm step.
- View and grouping choices persist on this device.

## Notes

- State is stored in agent metadata (`paseo-ack-dot.doneAt`), so it is shared across clients.
- Keyboard extras (Alt hold, Tab switch) are web/desktop only.
- UI text is Korean.
