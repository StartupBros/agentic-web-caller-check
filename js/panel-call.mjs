// The one other website this page talks to, and how it asks without an AI model: the same
// public manifest and browser bridge that any agent on the open agentic web would use.
import { ActionBridgeClient } from "../runtime/action-transport.js";

export const PANEL = {
  origin: "https://startupbros-com.github.io",
  page: "https://startupbros-com.github.io/synthetic-panel-agent/",
  network: "synthetic_panel",
  action: "second_opinion",
};
// No agent is waiting here, so allow for a slow line: 41 MB in three minutes is 2 megabits a second.
const PATIENCE = 180000;

/** The panel's hidden page, kept open between questions so it loads its reader model once. */
let bridge = null;
/** The panel answers one question at a time, so the next waits for the last, even one nobody wants any more. */
let last = null;

async function connect(signal) {
  const response = await fetch(`${PANEL.page}agent-manifest.json`, { credentials: "omit", redirect: "error", signal });
  if (!response.ok) throw new Error(`The panel's manifest returned HTTP ${response.status}.`);
  const manifest = await response.json();
  const url = new URL(manifest.actions.bridge, PANEL.page);
  if (url.origin !== PANEL.origin) throw new Error("The panel's bridge is on another site.");
  const client = new ActionBridgeClient(url.href, manifest.brand);
  try {
    try {
      await client.connect();
    } catch {
      // The runtime gives the page 10 seconds to open, too few for some first loads.
      // Nothing was sent by then, so opening it once more is safe.
      signal.throwIfAborted();
      await client.connect();
    }
    const catalog = await client.request("catalog");
    if (!catalog.some((action) => action.name === PANEL.action && action.effect === "read")) {
      throw new Error("The panel no longer shares second_opinion.");
    }
    signal.throwIfAborted();
    return client;
  } catch (error) {
    client.dispose();
    throw error;
  }
}

/**
 * Ask the panel's shared action from this page.
 *
 * :param input: The action's arguments: kind, headlines and your_pick.
 * :param step: Called with "reading" when the panel's site has described itself.
 * :return: The panel's own answer.
 */
export function askPanel(input, step = () => {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PATIENCE);
  const tooLong = new Promise((_, reject) => {
    stop.signal.addEventListener("abort", () => reject(new Error("The panel took too long.")), { once: true });
  });
  const before = last;
  const answer = async () => {
    await before?.catch(() => {});
    stop.signal.throwIfAborted();
    bridge ??= await connect(stop.signal);
    step("reading");
    return bridge.request("execute", { name: PANEL.action, args: input, requestId: crypto.randomUUID(), slyData: {} });
  };
  const run = async () => {
    try {
      return await Promise.race([answer(), tooLong]);
    } catch (error) {
      bridge?.dispose();
      bridge = null;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
  last = run();
  return last;
}

/**
 * Report every real second_opinion result the assistant's runtime gets from the panel, so the
 * page can show the panel's own numbers instead of the chat's retelling of them. A call that
 * refuse() gives a reason against never leaves this page, and the agent gets the reason.
 */
export function watchPanel(actions, tell, refuse = () => null) {
  const register = actions.register.bind(actions);
  actions.register = (scope, definition, execute = definition.execute) => {
    const fromPanel = new URL(scope.base).origin === PANEL.origin && definition.name === PANEL.action;
    return register(scope, definition, !fromPanel ? execute : async (args, context) => {
      const reason = refuse(args);
      if (reason) throw new Error(reason);
      tell({ state: "reading", args });
      try {
        const result = await execute(args, context);
        tell({ state: "answered", args, result });
        return result;
      } catch (error) {
        tell({ state: "failed", args, error });
        throw error;
      }
    });
  };
}
