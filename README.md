# Story Desk

A draft editor whose agent checks your headlines against your story, commits to one, and then asks
another website, [Synthetic Panel](https://startupbros-com.github.io/synthetic-panel-agent/), whether
readers would agree. It strikes out a headline that the story contradicts, and shows the story's sentence. You can overrule it.

It can write headlines, too, but a good chatbot writes better ones: on 12 news stories, two other AI
editors preferred a plain chatbot's headline in 22 of 24 comparisons. Bring your own and let it check them.

You can also skip the agent: type your own headlines, mark the one you would run, and press
**Ask the panel**. That needs no key.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). Nothing here
is published or saved.

## Run it on your computer

From the root of a clone of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web),
with the path to this folder:

```shell
node skills/agentify-website/scripts/serve_site.mjs /path/to/this/folder --port 8081
```

It asks the public Synthetic Panel, so it needs the internet.

## What goes where

The assistant needs your own AI provider key. It sends your messages and the draft on the page to
the provider you pick. The key stays in this browser. To take it out, delete the saved setup in AI
model settings, then close the tab.

## Linked site

- Partner network: `https://startupbros-com.github.io/synthetic-panel-agent/synthetic_panel`
- The agent asks you first, on a card with the partner's name, its host, a token estimate and
  everything that will be sent. **Always allow** skips the card for every partner on that host
  until you reload the page.
- The panel gets the headlines and the agent's pick, never the story. The agent is told never to
  put names, emails, phone numbers or booking codes in a request. The runtime does not filter
  them, so read the card.
- The panel's network runs in your browser, on your key, with one action from the panel's site:
  `second_opinion`. A call costs more than the card's estimate, because it covers only the request.
- **Ask the panel** uses the same action without an agent or a key. It sends the headlines and your
  pick to a hidden page of the panel's site in your browser, where they are scored.

Network URL of this site: `https://startupbros.github.io/agentic-web-caller-check/story_desk`. An
agent site that calls it gets none of this page's tools, so its assistant can only point here, and
its visitor sees a second card when this network asks the panel.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css`, `js/` | The page |
| `story_desk.hocon`, `site-actions.js`, `site.js` | The agent, the page actions it uses, and the assistant |
| `story_desk.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/` | Written by the sponsor's `build_network.mjs`. Don't edit by hand |
| `runtime/` | The sponsor's runtime, unchanged |

Our code is MIT (`LICENSE`). Credits are in [`NOTICE.txt`](NOTICE.txt).
