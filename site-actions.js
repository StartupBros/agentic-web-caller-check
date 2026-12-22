// Changed by StartupBros from the starter template in cognizant-ai-labs/agentic-web (Apache-2.0, runtime/LICENSE.txt).
// What the assistant on this page can do. agent-manifest.json loads this file and lists the
// names in actions.agentTools; each becomes the model tool website_<name>.
import { App, MOST } from "./js/desk.mjs";

const headline = { type: "string", minLength: 1, maxLength: 200 };

export function registerActions(actions) {
  actions.register({
    name: "get_draft",
    description: "Read this page: the draft's current headline and story, the listed headlines, which one the visitor or the agent picked, what was struck, and the panel's last answer.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.desk.look(),
  });
  actions.register({
    name: "commit_pick",
    description: "Put a list of headlines on the page and commit to one, before the panel is asked. Returns request, the exact text to send to the panel, and changed when the page corrected the list or the pick. Calling it again replaces the list and clears the panel's answer.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["struck", "headlines", "pick"],
      properties: {
        struck: {
          type: "array",
          maxItems: MOST,
          description: "First, the headlines on the page that the story contradicts. [] when there are none.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["headline", "story_says"],
            properties: { headline, story_says: { type: "string", minLength: 4, maxLength: 200, description: "The story's own words that show it, copied exactly. At least three words." } },
          },
        },
        headlines: {
          type: "array",
          minItems: 2,
          maxItems: MOST,
          description: "The headlines that are left, and any you were asked to write, never one you struck. The draft's current one comes first.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["headline", "story_says"],
            properties: { headline, story_says: { type: "string", maxLength: 200, description: "The story's own words that make this headline true, copied exactly. A few words are enough." } },
          },
        },
        pick: { ...headline, description: "The one you expect readers to click most, word for word as in headlines." },
      },
    },
    execute: ({ headlines, pick, struck }) => App.desk.commit(headlines, pick, { struck }),
  });
  actions.register({
    name: "use_headline",
    description: "Put one of the listed headlines on the draft. Call it only when the visitor asks for that. The visitor can undo it.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["headline"],
      properties: { headline: { ...headline, description: "Word for word as listed on the page." } },
    },
    execute: ({ headline: wanted }) => App.desk.use(wanted),
  });
}
