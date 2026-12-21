import type { PluginAgentSnapshot, PluginTheme } from "@getpaseo/plugin";
import {
  type AgentRef,
  type PluginComposer,
  type PluginComposerPillItemProps,
  type PluginIconProps,
  type PluginScreenProps,
  type PluginSidebarItemProps,
  type PluginWorkspaceRowBadgeItemProps,
  openExternalUrl,
  useAgent,
  useAgents,
  useComposers,
  usePaseo,
  useWorkspace,
  useWorkspaceLayout,
  useWorkspaces,
} from "@getpaseo/plugin/client";
import { ComposerPill, Modal, ScrollView, SidebarRow, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Fragment, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type View as RNView,
} from "react-native";
import { DONE_KEY, LAST_DONE_KEY, doneAt, lastDoneAt } from "../shared/keys";
import { fuzzyScore } from "./fuzzy";
import { allowAltClicks, captureDigitKeys, captureTabKey, captureTyping, loadPref, savePref } from "./web";

export const SCREEN_ID = "unacked";
export const OPEN_ACTION_ID = "open-unacked";

/** Indicator color. Fixed (not from the theme) so it stands out from Paseo's own green dot. */
const DOT_COLOR = "#FF6A00";

/** Icon component: ignores the surface's color and draws a solid dot. */
function Dot({ size }: PluginIconProps) {
  const d = Math.round(size * 0.75);
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: DOT_COLOR }} />
    </View>
  );
}

/** Unlit dot: hollow ring in the indicator color. */
function OffDot({ size }: PluginIconProps) {
  const d = Math.round(size * 0.75);
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 1.5, borderColor: DOT_COLOR, opacity: 0.6 }} />
    </View>
  );
}

const isUnacked = (agent: PluginAgentSnapshot) => !agent.background && doneAt(agent.metadata) !== null;

const newestFirst = (a: PluginAgentSnapshot, b: PluginAgentSnapshot) =>
  (doneAt(b.metadata) ?? "").localeCompare(doneAt(a.metadata) ?? "");

function useUnackedAgents(workspaceId?: string): readonly AgentRef[] {
  return useAgents({
    where: (agent) => isUnacked(agent) && (!workspaceId || agent.workspaceId === workspaceId),
    orderBy: newestFirst,
  });
}

type AckablePaseo = ReturnType<typeof usePaseo>;

export function ack(paseo: AckablePaseo, agent: string | AgentRef) {
  return paseo.agents
    .ref(agent)
    .setMetadata({ [DONE_KEY]: null })
    .catch((error: unknown) => console.error("[paseo-ack-dot] ack failed", error));
}

/**
 * Time shown for an agent: its last completion, whether acknowledged or not, so toggling the
 * acknowledgement never moves it; last activity while running or when no completion is recorded.
 */
function shownTime(agent: PluginAgentSnapshot): string {
  const at = doneAt(agent.metadata);
  if (at) return at;
  if (agent.status === "running") return agent.lastActivityAt;
  return lastDoneAt(agent.metadata) ?? agent.lastActivityAt;
}

/** Puts an acknowledged agent back in the unacked list (orange), keeping its shown time. */
function unack(paseo: AckablePaseo, agent: PluginAgentSnapshot) {
  const at = shownTime(agent);
  return paseo.agents
    .ref(agent.id)
    .setMetadata({ [DONE_KEY]: at, [LAST_DONE_KEY]: at })
    .catch((error: unknown) => console.error("[paseo-ack-dot] unack failed", error));
}

function since(iso: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

/** Sidebar workspace row: count of unacknowledged agents. Display only. */
export function WorkspaceBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const count = useUnackedAgents(workspaceId).length;
  if (count === 0) return null;
  return (
    <WorkspaceRowBadge
      icon={Dot}
      label={String(count)}
      tone="warning"
      accessibilityLabel={`미확인 완료 ${count}개`}
    />
  );
}

/** Above the composer of an unacknowledged agent; press to acknowledge. */
export function AckPill({ agentId }: PluginComposerPillItemProps) {
  const paseo = usePaseo();
  const agent = useAgent(agentId);
  if (!agent || agent.status === "running") return null;
  const at = doneAt(agent.metadata);
  return at ? (
    <ComposerPill icon={Dot} label={`완료 ${since(at)} · 확인`} title="완료 표시 끄기" onPress={() => ack(paseo, agentId)} />
  ) : (
    <ComposerPill
      icon={OffDot}
      label={`완료 ${since(shownTime(agent))} · 검토 대기`}
      title="완료 표시 다시 켜기"
      onPress={() => unack(paseo, agent)}
    />
  );
}

let modalToggle: (() => void) | null = null;

/** Toggles the sidebar's modal. False when no sidebar item is mounted. */
export function toggleUnackedModal(): boolean {
  if (!modalToggle) return false;
  modalToggle();
  return true;
}

/** Sidebar header row: opens the list in a modal, like Paseo's own header rows. */
export function SidebarItem({ theme }: PluginSidebarItemProps) {
  const [open, setOpen] = useState(false);
  const count = useUnackedAgents().length;
  // Action handlers go inactive under an open dialog, so the shortcut reaches the modal through
  // this module-level toggle instead; while the sidebar is unmounted the action opens the screen.
  useEffect(() => {
    const toggle = () => setOpen((value) => !value);
    modalToggle = toggle;
    return () => {
      if (modalToggle === toggle) modalToggle = null;
    };
  }, []);
  return (
    <>
      <SidebarRow
        icon={count > 0 ? Dot : "CircleCheck"}
        label={count > 0 ? `미확인 완료 (${count})` : "미확인 완료"}
        onPress={() => setOpen(true)}
      />
      <Modal title="미확인 완료" icon={<Dot size={16} color={DOT_COLOR} />} open={open} onOpenChange={setOpen}>
        <Modal.Content scrollable={false} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 0 }}>
          {open ? <ModalBody theme={theme} onOpened={() => setOpen(false)} /> : null}
        </Modal.Content>
      </Modal>
    </>
  );
}

const AGENT_PANEL_ID = "paseo/agent";

function TextButton({ theme, label, onPress }: { theme: PluginTheme; label: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 5,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <Text style={{ color: theme.colors.accent, fontSize: theme.fontSize?.sm ?? 12 }}>{label}</Text>
    </Pressable>
  );
}

/** Opens the agent's tab, then puts the cursor in its composer once the modal has closed. */
function openAgent(agent: PluginAgentSnapshot, composer?: PluginComposer) {
  void openExternalUrl(`paseo://h/${encodeURIComponent(agent.hostId)}/agent/${encodeURIComponent(agent.id)}`);
  if (composer) setTimeout(() => composer.focus().catch(() => {}), 150);
}

function openWorkspace(hostId: string, workspaceId: string) {
  void openExternalUrl(`paseo://h/${encodeURIComponent(hostId)}/workspace/${encodeURIComponent(workspaceId)}`);
}

/** Agent ids in the order their chat tabs appear: panes in reading order, then tabs within each pane. */
const NO_TABS: readonly string[] = [];

function useAgentTabOrder(workspaceId: string): readonly string[] {
  return (
    useWorkspaceLayout(workspaceId, (state) => {
      const panelOf = new Map(state.tabs.map((tab) => [tab.id, tab]));
      return state.panes.flatMap((pane) =>
        pane.tabIds.flatMap((id) => {
          const tab = panelOf.get(id);
          const agentId = tab?.panelId === AGENT_PANEL_ID ? tab.params.agentId : undefined;
          return typeof agentId === "string" ? [agentId] : [];
        }),
      );
    }) ?? NO_TABS
  );
}

/** Tab order first; agents without an open tab keep their incoming order after them. */
function sortByTabs(refs: readonly AgentRef[], tabOrder: readonly string[]): AgentRef[] {
  const rank = (ref: AgentRef) => {
    const index = tabOrder.indexOf(ref.id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...refs].sort((a, b) => rank(a) - rank(b));
}

/**
 * The agent's last user instruction, one line. Read from the tail of its timeline; refetched when
 * the agent's status changes (a new instruction starts a turn), not on every activity tick.
 */
function useLastPrompt(agent: PluginAgentSnapshot | null): string | null {
  const paseo = usePaseo();
  const { data } = useQuery({
    queryKey: ["paseo-ack-dot", "last-prompt", agent?.id, agent?.status],
    enabled: !!agent,
    staleTime: Infinity,
    queryFn: async () => {
      const page = await paseo.agents
        .ref(agent!.id)
        .timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
      for (let i = page.entries.length - 1; i >= 0; i--) {
        const item = page.entries[i]!.item;
        if (item.type === "user_message") return item.text.replace(/\s+/g, " ").trim() || null;
      }
      return null;
    },
  });
  return data ?? null;
}

/** Rows numbered 1..10 register their open action here; the modal's number keys call it. */
const NumberKeys = createContext<Map<number, () => void> | null>(null);
const MAX_NUMBER = 10;

/**
 * Row: press to open the agent, "확인" to acknowledge, "검토 대기" (finished, acknowledged agents) to
 * mark it unacknowledged again. The dot shows only while unacknowledged; the time is its last
 * completion either way (see shownTime). `showProject` puts the project name on the right for ungrouped lists;
 * `showRunning` puts a spinner in the dot's place while the agent works.
 */
function Row({
  agentRef,
  theme,
  onOpened,
  showProject,
  showRunning,
  number,
}: {
  agentRef: AgentRef;
  theme: PluginTheme;
  onOpened?(): void;
  showProject?: boolean;
  showRunning?: boolean;
  /** 1-based position in the list; 1..10 get a label and a number key (10 is key 0). */
  number?: number;
}) {
  const paseo = usePaseo();
  const agent = useAgent(agentRef);
  const project = useWorkspace(agent?.workspace ?? "", (w) => w.projectDisplayName);
  const composer = useComposers({ agentId: agentRef.id })[0];
  const lastPrompt = useLastPrompt(agent ?? null);
  const numberKeys = useContext(NumberKeys);
  const keyed = numberKeys && agent && number !== undefined && number <= MAX_NUMBER ? number : undefined;
  useEffect(() => {
    if (keyed === undefined || !numberKeys || !agent) return;
    const open = () => {
      openAgent(agent, composer);
      onOpened?.();
    };
    numberKeys.set(keyed, open);
    return () => {
      if (numberKeys.get(keyed) === open) numberKeys.delete(keyed);
    };
  }, [keyed, numberKeys, agent, composer, onOpened]);
  if (!agent) return null;
  const at = doneAt(agent.metadata);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${agent.title ?? agent.id} 열기`}
        onPress={() => {
          openAgent(agent, composer);
          onOpened?.();
        }}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingVertical: 6,
          paddingHorizontal: 8,
          borderRadius: 6,
          backgroundColor: pressed ? theme.colors.surface2 : "transparent",
        })}
      >
        {numberKeys ? (
          <Text style={{ width: 14, textAlign: "center", color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
            {keyed === undefined ? "" : keyed % MAX_NUMBER}
          </Text>
        ) : null}
        <View style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center" }}>
          {showRunning && agent.status === "running" ? (
            <ActivityIndicator size={12} color={theme.colors.foregroundMuted} />
          ) : (
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: at ? DOT_COLOR : "transparent" }} />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14 }}>
            {agent.title ?? "제목 없음"}
          </Text>
          {lastPrompt ? (
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
              {lastPrompt}
            </Text>
          ) : null}
        </View>
        <Text style={{ flexShrink: 0, color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
          {since(shownTime(agent))}
        </Text>
        {showProject && project ? (
          <Text numberOfLines={1} style={{ maxWidth: "40%", color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
            {project}
          </Text>
        ) : null}
      </Pressable>
      {at ? (
        <TextButton theme={theme} label="확인" onPress={() => void ack(paseo, agentRef)} />
      ) : agent.status !== "running" ? (
        <TextButton theme={theme} label="검토 대기" onPress={() => void unack(paseo, agent)} />
      ) : null}
    </View>
  );
}

/** Neighbours this far apart in time get a vertical ellipsis between them (ming_helper LIST_GAP_S). */
const LIST_GAP_MS = 3 * 3600 * 1000;

const activityTime = shownTime;
const doneTime = (agent: PluginAgentSnapshot) => doneAt(agent.metadata);

/** "⋮" between two time-ordered rows whose times are at least LIST_GAP_MS apart; else nothing. */
function TimeGap({
  theme,
  prev,
  next,
  time,
}: {
  theme: PluginTheme;
  prev: AgentRef;
  next: AgentRef;
  time(agent: PluginAgentSnapshot): string | null;
}) {
  const a = useAgent(prev, time);
  const b = useAgent(next, time);
  if (!a || !b || Math.abs(Date.parse(a) - Date.parse(b)) < LIST_GAP_MS) return null;
  return (
    <Text style={{ width: 14, marginLeft: 8, textAlign: "center", lineHeight: 14, color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
      ⋮
    </Text>
  );
}

/** One workspace: its name, then its agents (already in tab order), numbered from `firstNumber`. */
function WorkspaceSection({
  workspaceId,
  sorted,
  firstNumber,
  theme,
  onOpened,
}: {
  workspaceId: string;
  sorted: readonly AgentRef[];
  firstNumber: number;
  theme: PluginTheme;
  onOpened?(): void;
}) {
  const name = useWorkspace(workspaceId, (w) => w.title ?? w.name);
  const hostId = useWorkspace(workspaceId, (w) => w.hostId);
  return (
    <View style={{ marginBottom: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name ?? workspaceId} 워크스페이스 열기`}
        onPress={() => {
          if (hostId) openWorkspace(hostId, workspaceId);
          onOpened?.();
        }}
        style={({ pressed }) => ({
          paddingHorizontal: 8,
          paddingTop: 4,
          paddingBottom: 2,
          borderRadius: 6,
          backgroundColor: pressed ? theme.colors.surface2 : "transparent",
        })}
      >
        <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: theme.fontSize?.sm ?? 12, fontWeight: "600" }}>
          {name ?? workspaceId}
        </Text>
      </Pressable>
      {sorted.map((ref, i) => (
        <Row key={ref.key} agentRef={ref} theme={theme} onOpened={onOpened} number={firstNumber + i} />
      ))}
    </View>
  );
}

/** "전부 확인" with an inline confirmation; acknowledges every unacked agent (in `workspaceId` if set). */
function AckAllButton({ theme, workspaceId }: { theme: PluginTheme; workspaceId?: string }) {
  const paseo = usePaseo();
  const [confirming, setConfirming] = useState(false);
  const refs = useUnackedAgents(workspaceId);
  if (refs.length === 0) return null;
  return confirming ? (
    <>
      <Text style={{ color: theme.colors.foreground, fontSize: theme.fontSize?.sm ?? 12 }}>
        {refs.length}개를 모두 확인할까요?
      </Text>
      <TextButton theme={theme} label="취소" onPress={() => setConfirming(false)} />
      <TextButton
        theme={theme}
        label="모두 확인"
        onPress={() => {
          refs.forEach((ref) => void ack(paseo, ref));
          setConfirming(false);
        }}
      />
    </>
  ) : (
    <TextButton theme={theme} label="전부 확인" onPress={() => setConfirming(true)} />
  );
}

/** The list, shared by the popover and the screen: project → workspace → agents in tab order. */
function UnackedList({
  theme,
  padding,
  workspaceId,
  onOpened,
  flat,
  hideHeader,
}: {
  theme: PluginTheme;
  padding: number;
  workspaceId?: string;
  onOpened?(): void;
  /** Ungrouped rows with project name and running spinner, like the all-tabs view. */
  flat?: boolean;
  /** Drops the count / "전부 확인" row; the modal has its own header. */
  hideHeader?: boolean;
}) {
  const refs = useUnackedAgents(workspaceId);
  const byWorkspace = useAgents({
    where: (agent) => isUnacked(agent) && (!workspaceId || agent.workspaceId === workspaceId),
    orderBy: newestFirst,
    groupBy: (agent) => agent.workspaceId,
  });
  const agentsOf = new Map(byWorkspace.map((group) => [group.key, group.items]));
  const projects = useWorkspaces({
    where: (w) => agentsOf.has(w.id),
    groupBy: (w) => ({ key: w.projectId, title: w.projectDisplayName }),
  });
  const [tabsOf, setTabsOf] = useState<Readonly<Record<string, readonly string[]>>>({});
  const onTabs = useCallback(
    (id: string, agentIds: readonly string[]) =>
      setTabsOf((prev) => (sameIds(prev[id], agentIds) ? prev : { ...prev, [id]: agentIds })),
    [],
  );
  // Grouped display order: each workspace's agents in tab order, then numbered top to bottom.
  let nextNumber = 1;
  const sections = projects.map((project) => ({
    project,
    workspaces: project.items.map((ws) => {
      const sorted = sortByTabs(agentsOf.get(ws.id) ?? [], tabsOf[ws.id] ?? NO_TABS);
      const firstNumber = nextNumber;
      nextNumber += sorted.length;
      return { ws, sorted, firstNumber };
    }),
  }));
  return (
    <View>
      {flat
        ? null
        : byWorkspace.map((group) => <TabCollector key={group.key} workspaceId={group.key} onTabs={onTabs} />)}
      {hideHeader ? null : (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: padding,
            paddingBottom: 8,
            marginBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
            {workspaceId ? "이 워크스페이스 · " : ""}
            {refs.length}개
          </Text>
          <AckAllButton theme={theme} workspaceId={workspaceId} />
        </View>
      )}
      <View style={{ paddingHorizontal: padding - 8 }}>
        {refs.length === 0 ? (
          <Text style={{ color: theme.colors.foregroundMuted, padding: 8 }}>미확인 완료가 없습니다.</Text>
        ) : flat ? (
          refs.map((ref, i) => (
            <Fragment key={ref.key}>
              {i > 0 ? <TimeGap theme={theme} prev={refs[i - 1]!} next={ref} time={doneTime} /> : null}
              <Row agentRef={ref} theme={theme} onOpened={onOpened} showProject showRunning number={i + 1} />
            </Fragment>
          ))
        ) : (
          sections.map(({ project, workspaces }) => (
            <View key={project.key} style={{ marginBottom: 8 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: (theme.fontSize?.sm ?? 12) - 1,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                }}
              >
                {project.title ?? project.key}
              </Text>
              {workspaces.map(({ ws, sorted, firstNumber }) => (
                <WorkspaceSection
                  key={ws.key}
                  workspaceId={ws.id}
                  sorted={sorted}
                  firstNumber={firstNumber}
                  theme={theme}
                  onOpened={onOpened}
                />
              ))}
            </View>
          ))
        )}
      </View>
    </View>
  );
}

/** Reports one workspace's open agent tabs to the parent; renders nothing. */
function TabCollector({
  workspaceId,
  onTabs,
}: {
  workspaceId: string;
  onTabs(workspaceId: string, agentIds: readonly string[]): void;
}) {
  const agentIds = useAgentTabOrder(workspaceId);
  useEffect(() => onTabs(workspaceId, agentIds), [workspaceId, agentIds, onTabs]);
  return null;
}

const sameIds = (a: readonly string[] | undefined, b: readonly string[]) =>
  a !== undefined && a.length === b.length && a.every((id, i) => id === b[i]);

const lastActivityFirst = (a: PluginAgentSnapshot, b: PluginAgentSnapshot) =>
  shownTime(b).localeCompare(shownTime(a));

/** Rows shown at first, and added each time the list is scrolled to its end. */
const ALL_TABS_PAGE = 20;

/**
 * Every open agent tab, ungrouped, most recently active first. A workspace with no known layout on
 * this client contributes all its agents. `projectQuery` keeps only agents whose project name
 * fuzzy-matches it (see fuzzy.ts); the order stays the same.
 */
function AllTabsList({
  theme,
  padding,
  onOpened,
  projectQuery,
  loadMore,
}: {
  theme: PluginTheme;
  padding: number;
  onOpened?(): void;
  projectQuery?: string;
  /** Set to a function that shows the next page; the scroll container calls it near the end. */
  loadMore: { current: (() => void) | null };
}) {
  const refs = useAgents({ where: (agent) => !agent.background, orderBy: lastActivityFirst });
  const needle = projectQuery ?? "";
  const matching = useWorkspaces({ where: (w) => fuzzyScore(needle, w.projectDisplayName) !== null });
  const matchingIds = new Set(matching.map((w) => w.id));
  const byWorkspace = useAgents({ where: (agent) => !agent.background, groupBy: (agent) => agent.workspaceId });
  const workspaceOf = new Map(byWorkspace.flatMap((group) => group.items.map((ref) => [ref.id, group.key] as const)));
  const [tabsOf, setTabsOf] = useState<Readonly<Record<string, readonly string[]>>>({});
  const onTabs = useCallback(
    (workspaceId: string, agentIds: readonly string[]) =>
      setTabsOf((prev) => (sameIds(prev[workspaceId], agentIds) ? prev : { ...prev, [workspaceId]: agentIds })),
    [],
  );
  const all = refs
    .filter((ref) => {
      const tabs = tabsOf[workspaceOf.get(ref.id) ?? ""];
      return !tabs || tabs.length === 0 || tabs.includes(ref.id);
    })
    .filter((ref) => !needle || matchingIds.has(workspaceOf.get(ref.id) ?? ""));
  const [limit, setLimit] = useState(ALL_TABS_PAGE);
  const total = all.length;
  useEffect(() => {
    const more = () => setLimit((value) => (value < total ? value + ALL_TABS_PAGE : value));
    loadMore.current = more;
    return () => {
      if (loadMore.current === more) loadMore.current = null;
    };
  }, [loadMore, total]);
  const rows = all.slice(0, limit);
  return (
    <View style={{ paddingHorizontal: padding - 8 }}>
      {byWorkspace.map((group) => (
        <TabCollector key={group.key} workspaceId={group.key} onTabs={onTabs} />
      ))}
      {rows.map((ref, i) => (
        <Fragment key={ref.key}>
          {i > 0 ? <TimeGap theme={theme} prev={rows[i - 1]!} next={ref} time={activityTime} /> : null}
          <Row agentRef={ref} theme={theme} onOpened={onOpened} showProject showRunning number={i + 1} />
        </Fragment>
      ))}
    </View>
  );
}

type ModalView = "unacked" | "tabs";

function Segment({ theme, label, active, onPress }: { theme: PluginTheme; label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: active ? theme.colors.surface2 : "transparent",
      }}
    >
      <Text style={{ color: active ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
        {label}
      </Text>
    </Pressable>
  );
}

const VIEW_PREF = "paseo-ack-dot.modalView";
const FLAT_PREF = "paseo-ack-dot.unackedFlat";

/** Persists across restarts on this device. */
function usePref<T extends string>(key: string, fallback: T, valid: readonly T[]): [T, (update: (value: T) => T) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = loadPref(key);
    return valid.includes(stored as T) ? (stored as T) : fallback;
  });
  const update = useCallback(
    (fn: (value: T) => T) =>
      setValue((prev) => {
        const next = fn(prev);
        savePref(key, next);
        return next;
      }),
    [key],
  );
  return [value, update];
}

/** Modal content: unacked list or all agent tabs; Tab or the switch flips between them. Persisted. */
function ModalBody({ theme, onOpened }: { theme: PluginTheme; onOpened(): void }) {
  const [view, updateView] = usePref<ModalView>(VIEW_PREF, "unacked", ["unacked", "tabs"]);
  const setView = (next: ModalView) => updateView(() => next);
  const [flat, updateFlat] = usePref(FLAT_PREF, "grouped", ["grouped", "flat"]);
  // Fixed body height keeps the modal's top edge still when the view changes.
  const { height } = useWindowDimensions();
  // Tab only switches the view while the modal is open; focus does not move.
  useEffect(() => captureTabKey(() => updateView((v) => (v === "unacked" ? "tabs" : "unacked"))), [updateView]);
  useEffect(() => allowAltClicks(), []);
  // Number keys open the row with that label in the current view.
  const [numberKeys] = useState(() => new Map<number, () => void>());
  useEffect(() => captureDigitKeys((n) => numberKeys.get(n)?.()), [numberKeys]);
  // The modal focuses its close button on open, where Space would close it. Move focus to an
  // invisible spot inside the modal: focus outside it makes the modal take the first Tab back.
  const focusSink = useRef<RNView>(null);
  useEffect(() => {
    const timer = setTimeout(() => focusSink.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);
  // A non-digit key starts a project-name search over all tabs in a text field; emptying the field
  // returns to the view.
  const [query, setQuery] = useState("");
  const queryRef = useRef("");
  const queryInput = useRef<TextInput>(null);
  const updateQuery = useCallback((next: string) => {
    queryRef.current = next;
    setQuery(next);
    if (next === "") setTimeout(() => focusSink.current?.focus(), 0);
  }, []);
  useEffect(
    () =>
      captureTyping((char) => {
        if (char === " " && queryRef.current === "") return false;
        updateQuery(queryRef.current + char);
        setTimeout(() => queryInput.current?.focus(), 0);
        return true;
      }),
    [updateQuery],
  );
  const count = useUnackedAgents().length;
  // The all-tabs list shows its next page when scrolled within this distance of the end.
  const loadMore = useRef<(() => void) | null>(null);
  const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (e.layoutMeasurement.height + e.contentOffset.y >= e.contentSize.height - 200) loadMore.current?.();
  };
  return (
    <View style={{ height: Math.round(height * 0.7) }}>
      <View ref={focusSink} focusable accessible={false} style={{ position: "absolute", width: 0, height: 0, opacity: 0 }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 10 }}>
        <Segment theme={theme} label={`미확인 완료 ${count}`} active={!query && view === "unacked"} onPress={() => setView("unacked")} />
        <Segment theme={theme} label="모든 탭" active={!query && view === "tabs"} onPress={() => setView("tabs")} />
        {query ? (
          <>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>프로젝트:</Text>
            <TextInput
              ref={queryInput}
              autoFocus
              value={query}
              onChangeText={updateQuery}
              style={{
                flex: 1,
                minWidth: 0,
                paddingHorizontal: 6,
                paddingVertical: 3,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: theme.colors.border,
                color: theme.colors.foreground,
                fontSize: theme.fontSize?.sm ?? 12,
              }}
            />
          </>
        ) : view === "unacked" ? (
          <TextButton
            theme={theme}
            label={flat === "flat" ? "묶어 보기" : "펼쳐 보기"}
            onPress={() => updateFlat((v) => (v === "flat" ? "grouped" : "flat"))}
          />
        ) : null}
        <Text style={{ marginLeft: "auto", marginRight: 4, color: theme.colors.foregroundMuted, fontSize: (theme.fontSize?.sm ?? 12) - 1 }}>
          Tab으로 전환
        </Text>
        <AckAllButton theme={theme} />
      </View>
      <NumberKeys.Provider value={numberKeys}>
        <ScrollView style={{ flex: 1 }} onScroll={onScroll} scrollEventThrottle={100}>
          {query ? (
            <AllTabsList key="search" theme={theme} padding={8} onOpened={onOpened} projectQuery={query} loadMore={loadMore} />
          ) : view === "unacked" ? (
            <UnackedList theme={theme} padding={8} onOpened={onOpened} flat={flat === "flat"} hideHeader />
          ) : (
            <AllTabsList key="tabs" theme={theme} padding={8} onOpened={onOpened} loadMore={loadMore} />
          )}
        </ScrollView>
      </NumberKeys.Provider>
    </View>
  );
}

/** Full-page list for the Command Center. `params.workspaceId` limits it to one workspace. */
export function UnackedScreen({ theme, layout, params }: PluginScreenProps) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ paddingVertical: 16 }}
    >
      <UnackedList theme={theme} padding={layout.compact ? 16 : 24} workspaceId={params.workspaceId} />
    </ScrollView>
  );
}
