import type { PluginServerContext } from "@getpaseo/plugin/server";
import { DONE_KEY, LAST_DONE_KEY, doneAt } from "./shared/keys";

export default function contribute(server: PluginServerContext) {
  // A new turn means the user sent this agent an instruction, so they have seen the result.
  server.addHook("agent.turn.before", async ({ agent }, { paseo }) => {
    if (doneAt(agent.metadata) === null) return;
    await paseo.agents.ref(agent.id).setMetadata({ [DONE_KEY]: null });
  });
  server.addHook("agent.turn.after", async ({ agent, outcome }, { paseo }) => {
    if (outcome.kind !== "completed" || agent.background) return;
    const now = new Date().toISOString();
    await paseo.agents.ref(agent.id).setMetadata({ [DONE_KEY]: now, [LAST_DONE_KEY]: now });
  });
  return () => {};
}
