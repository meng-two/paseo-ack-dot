import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  AckPill,
  OPEN_ACTION_ID,
  SCREEN_ID,
  SidebarItem,
  UnackedScreen,
  WorkspaceBadge,
  ack,
  toggleUnackedModal,
} from "./client/unacked";
import { watchEnter } from "./client/web";
import { DONE_KEY, doneAt } from "./shared/keys";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addAction({
      id: OPEN_ACTION_ID,
      title: "미확인 완료 창 열기",
      context: "global",
      run: ({ openScreen }) => {
        if (!toggleUnackedModal()) openScreen({ screenId: SCREEN_ID });
      },
    }),
    client.addKeybinding({ action: OPEN_ACTION_ID, combo: "Alt+V" }),
    client.addKeybinding({ id: "open-unacked-2", action: OPEN_ACTION_ID, combo: "Ctrl+Shift+Space" }),
    client.addScreen({
      id: SCREEN_ID,
      title: (params) => (params.workspaceId ? "미확인 완료 (워크스페이스)" : "미확인 완료"),
      Component: UnackedScreen,
    }),
    client.addSidebarHeaderItem({ id: SCREEN_ID, title: "미확인 완료", Component: SidebarItem }),
    client.addWorkspaceRowBadgeItem({
      id: "unacked",
      title: "미확인 완료",
      icon: "CircleCheck",
      Component: WorkspaceBadge,
    }),
    client.addComposerPillItem({ id: "ack", title: "완료 확인", Component: AckPill }),
    client.addCommandCenterItem({
      id: "open-list",
      title: "미확인 완료 목록 열기",
      icon: "CircleCheck",
      keywords: ["unacked", "done", "완료"],
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: SCREEN_ID }),
    }),
    client.addCommandCenterItem({
      id: "open-workspace-list",
      title: "이 워크스페이스의 미확인 완료 보기",
      icon: "CircleCheck",
      keywords: ["unacked", "done", "완료"],
      context: "workspace",
      onSelect: ({ openScreen, workspace }) =>
        openScreen({ screenId: SCREEN_ID, params: { workspaceId: workspace.id } }),
    }),
    client.addCommandCenterItem({
      id: "ack-agent",
      title: "이 에이전트 완료 확인",
      icon: "CircleCheck",
      keywords: ["ack", "done", "완료", "확인"],
      context: "agent",
      onSelect: async ({ paseo, agent }) => {
        if (doneAt(agent.metadata)) await ack(paseo, agent.ref);
      },
    }),
    // Enter anywhere in the focused agent's tab acknowledges it, even with nothing to send.
    // Shift+Enter (new line) is ignored. A text box counts only if it holds the composer's prompt.
    watchEnter((textarea) => {
      for (const composer of client.composers({ focused: true })) {
        if (composer.context !== "agent") continue;
        if (textarea !== null && composer.prompt !== textarea) continue;
        if (doneAt(composer.agent.metadata) === null) continue;
        composer
          .setMetadata({ [DONE_KEY]: null })
          .catch((error: unknown) => console.error("[paseo-ack-dot] ack failed", error));
      }
    }),
  ];
  return () => cleanups.forEach((cleanup) => cleanup());
}
