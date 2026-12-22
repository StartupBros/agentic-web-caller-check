// The desk: a draft, a short list of headlines with one pick, and what the panel said about it.
// site-actions.js imports App, so the assistant and the page's own controls run the same code.
import { askPanel, PANEL } from "./panel-call.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export const MOST = 8;
const LONGEST = 200;
const CHECK = "Check the headlines on the page.";
const SAMPLE = [
  "Library adds tools to its lending collection",
  "Their only hardware store closed. Then the library bought a drill.",
  "This library lends out 214 tools. Every one of them came back.",
  "The library where a tile saw is as easy to borrow as a novel",
];

// Pasted headlines can carry marks nobody sees (zero-width spaces, soft hyphens). Models drop them.
const UNSEEN = /[\u00AD\u200B\u200E\u200F\u2060\uFEFF]/g;
export const tidy = (text) => String(text ?? "").replace(UNSEEN, "").replace(/\s+/g, " ").trim();
/** Models also swap curly quotes for straight ones. Two headlines that differ only in that are the same headline. */
const straight = (text) => tidy(text).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
const like = (list, text) => list.find((headline) => straight(headline) === straight(text));
/** An agent also drops a full stop or changes a capital. Find the headline on the page that it means. */
const loose = (text) => straight(text).toLowerCase().replace(/[\s.,;:!…]+$/u, "");
const meant = (list, text) => like(list, text) ?? list.find((headline) => loose(headline) === loose(text));
/** Only the letters and numbers, to tell whether the panel has scored a line already. */
const bare = (text) => loose(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Check a list and its pick. Returns {ok, headlines, pick} or {ok: false, reason}. */
export function seal(list, pick) {
  const refuse = (reason) => ({ ok: false, reason });
  const headlines = (Array.isArray(list) ? list : []).map(tidy);
  if (headlines.length < 2 || headlines.length > MOST) return refuse(`Give 2 to ${MOST} headlines.`);
  if (headlines.some((headline) => !headline)) return refuse("One of the headlines is empty.");
  if (headlines.some((headline) => headline.length > LONGEST)) return refuse(`Keep each headline to ${LONGEST} characters.`);
  if (new Set(headlines.map((headline) => straight(headline).toLowerCase())).size < headlines.length) return refuse("Two of the headlines are the same.");
  if (!like(headlines, pick)) return refuse("The pick must be one of the headlines, word for word.");
  return { ok: true, headlines, pick: like(headlines, pick) };
}

/** Where a quote sits in the story, if the story has it as whole words: three or more, or two with a number. Otherwise null. */
function find(quote, story) {
  const words = straight(quote).replace(/^[^\p{L}\p{N}]+|[\s.,;:!?"'…)]+$/gu, "");
  if (words.split(" ").length < (/\d/.test(words) ? 2 : 3)) return null;
  // A number starts at its sign or currency mark and does not stop at a comma or a point: “400” is not in “$11,400”.
  // A word does not stop at an apostrophe or a hyphen: “We can” is not in “We can’t”.
  const copied = new RegExp(`(?<![\\p{L}\\p{N}]|\\p{N}[.,]|\\p{L}['-])[$€£+−-]*${words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\p{L}\\p{N}]|[.,]\\p{N}|['-]\\p{L})%?[.!?]?`, "iu");
  // Only an empty line ends a paragraph: pasted email and PDF text breaks lines in mid-sentence.
  const parts = String(story).split(/\n\s*\n/).map(tidy).filter(Boolean);
  const text = parts.join(" ");
  const found = copied.exec(straight(text));
  return found && { text, parts, from: found.index, to: found.index + found[0].length };
}

/** The quote in the story's own spelling, or null. */
export function quoted(quote, story) {
  const at = find(quote, story);
  return at && at.text.slice(at.from, at.to);
}

/**
 * The whole sentence a quote comes from, so a few words cannot say the opposite of what the story does. Where the
 * end of a sentence is in doubt, this shows more of the story: a point ends one only before a capital, and not after
 * a short capitalized word or an abbreviation, as in “Calif. Rep. Lee”, “Dec. 9” or “9 p.m. Monday”.
 */
export function sentence(quote, story) {
  const at = find(quote, story);
  if (!at) return null;
  const ends = [0];
  for (const { index, 0: mark } of at.text.matchAll(/(?<!(?<!\p{L})(?:\p{Lu}\p{L}{0,4}|vs|etc|\p{Ll}\.\p{Ll}))[.!?…]+["'”’)]*(?=\s+["'“‘(]*\p{Lu})/gu)) ends.push(index + mark.length);
  let length = 0;
  for (const part of at.parts) ends.push((length += part.length + 1) - 1);
  const from = Math.max(...ends.filter((end) => end <= at.from));
  const to = Math.min(...ends.filter((end) => end >= at.to));
  const whole = at.text.slice(from, to).trim();
  if (whole.length <= 600) return whole;
  const before = at.text.slice(Math.max(from, at.from - 250), at.from).replace(/^\S*\s/, "");
  const after = at.text.slice(at.to, Math.min(to, at.to + 250)).replace(/\s\S*$/, "");
  return `…${before}${at.text.slice(at.from, at.to)}${after}…`;
}

/**
 * Check the headlines an agent wants to drop. Each must be on the page, and needs words copied from the
 * story, so a visitor can see the reason and an agent cannot drop a headline on a made-up one.
 */
export function strike(struck, story, page) {
  const kept = [];
  for (const { headline, story_says: quote } of struck ?? []) {
    const listed = meant(page, headline);
    if (!listed) return { ok: false, reason: `Strike only headlines that are on the page. Not there: ${tidy(headline).slice(0, 120)}` };
    const found = quoted(quote, story);
    if (!found) {
      return { ok: false, reason: `story_says must be three or more words copied from the story, exactly. Not found: ${tidy(quote).slice(0, 120)}` };
    }
    kept.push({ headline: listed, quote: found });
  }
  return { ok: true, struck: kept };
}

/**
 * The list when a visitor asked for a check. It is theirs: every headline they had that was not struck, whatever
 * the agent sent, and the pick they marked. The agent's own headlines count only when striking left fewer than two.
 */
export function checkOnly({ headlines, pick }, { current, listed, picked, struck }) {
  const left = listed.filter((headline, i) => !like(struck, headline) && !listed.slice(0, i).some((earlier) => straight(earlier).toLowerCase() === straight(headline).toLowerCase()));
  if (current && left.length < MOST && like(headlines, current) && !meant(left, current)) left.unshift(current);
  const extra = headlines.filter((headline) => !like(left, headline));
  const enough = left.length > 1;
  return {
    headlines: enough ? left : [...left, ...extra],
    pick: picked && like(left, picked) ? picked : pick,
    left_out: enough ? extra : [],
    put_back: left.filter((headline) => !like(headlines, headline)),
  };
}

/** The whole message for the panel's agent. The consent card shows it before it is sent. */
export function requestFor({ headlines, pick }) {
  return [`Which of these article headlines will readers click? My pick: "${pick}"`, ...headlines.map((headline, i) => `${i + 1}. ${headline}`)].join("\n");
}

/** True when the panel was asked about exactly what was committed and nothing more, so the pick could not move afterwards. */
export function sameQuestion(sealed, args) {
  return Object.keys(args).every((name) => ["kind", "headlines", "your_pick"].includes(name))
    && args.kind === "article_headline"
    && args.headlines.length === sealed.headlines.length
    && sealed.headlines.every((headline) => like(args.headlines, headline))
    && straight(args.your_pick) === straight(sealed.pick);
}

/** The panel's answer in the visitor's own typing, after sameQuestion() has passed. */
export function inOurWords(sealed, result) {
  const ours = (text) => like(sealed.headlines, text) ?? text;
  return { ...result, run: ours(result.run), instead_of: ours(result.instead_of), ranking: result.ranking.map((entry) => ({ ...entry, headline: ours(entry.headline) })) };
}

/** What the page says for one answer: a lead-in, the headline to run if one is clearly ahead, and why. */
export function words(result, whose = "your") {
  if (result.verdict === "toss_up") {
    return { lead: `Too close to call, so keep ${whose} pick.`, run: "", why: `The panel can’t separate it from “${result.instead_of}”.` };
  }
  return { lead: result.verdict === "agree" ? `It would run ${whose} pick, too` : "It would run this one instead", run: result.run, why: result.why };
}

export class Desk {
  constructor() {
    this.sealed = null;
    this.answer = null;
    /** Set by site.js once the assistant can answer. Sends one chat message. */
    this.say = null;
    /** The page as the agent last read it. It may not replace a list it has not seen. */
    this.read = null;
    /** The visitor's own list, kept while the agent's is on the page. */
    this.mine = null;
    /** True while the marked headline is the agent's choice, until the visitor marks one. */
    this.agentPicked = false;
    /** The words of the story the agent gave for each headline. */
    this.says = new Map();
    /** The headlines on the page that the agent wrote. */
    this.wrote = new Set();
    /** What the agent struck, each with the story's words, until the visitor keeps it or those words go. */
    this.struck = [];
    /** Every question the panel has answered: its headlines, and the pick made before the answer. */
    this.answered = [];
    /** Set by site.js: the last thing the visitor told the agent. */
    this.told = null;
    /** What the visitor told the agent to start this turn. A later “thanks” does not turn a check into something else. */
    this.task = null;
  }

  /** The visitor asked the agent to check the list, not to write one. */
  checking() {
    return this.task === CHECK;
  }

  /**
   * What the agent may pick from a list: what the panel has not scored, and what was the pick when it did. A headline
   * it saw win is no longer a guess. Anything goes when nothing else is left, as when the earlier pick was struck.
   */
  open(headlines) {
    const free = headlines.filter((headline) => {
      const last = this.answered.findLast((one) => one.headlines.some((scored) => bare(scored) === bare(headline)));
      return !last || bare(last.pick) === bare(headline);
    });
    return free.length ? free : headlines;
  }

  start() {
    this.restore();
    $("ideas").addEventListener("input", (event) => {
      if (event.target.matches("textarea")) this.typed = true;
      else this.agentPicked = false;
      this.reset();
      this.label();
    });
    // Clicking the mark the agent left changes nothing on the page, but makes the pick the visitor's.
    $("ideas").addEventListener("click", (event) => {
      if (!event.target.matches("input") || !this.agentPicked) return;
      this.agentPicked = false;
      this.keep();
    });
    $("headline").addEventListener("input", () => this.settle?.());
    document.addEventListener("input", () => this.keep());
    $("ideas-form").addEventListener("submit", (event) => { event.preventDefault(); this.ask(); });
    $("add-idea").addEventListener("click", () => { this.addRow(""); this.reset(); this.rows().at(-1).text.focus(); });
    $("own-list").addEventListener("click", () => {
      const { headlines, pick } = this.mine;
      this.struck = this.struck.filter(({ headline }) => !meant(headlines, headline));
      this.list(headlines, pick);
      this.agentPicked = false;
      this.typed = true;
      this.offerList(null);
      this.reset();
      this.keep();
      this.rows()[0].text.focus();
    });
    $("agent-ask").addEventListener("click", () => this.hand());
    $("story").addEventListener("input", () => this.ownStory());
  }

  /** A visitor's own story takes the sample's headlines off the page, and the agent's for it. What the visitor typed stays. */
  ownStory() {
    const sample = this.sample?.story.split("\n\n").some((part) => $("story").value.includes(part));
    $("sample-note").hidden = !sample;
    if (sample || !this.sample) return this.recheck();
    if (tidy($("headline").value) === this.sample.headline) $("headline").value = "";
    const { listed_headlines: listed, visitors_pick: pick } = this.draft();
    const theirs = [...listed, ...this.struck.map(({ headline }) => headline)].filter((headline) => !SAMPLE.includes(headline) && !this.wrote.has(headline));
    this.struck = [];
    this.list([...theirs, "", ""].slice(0, Math.max(2, Math.min(theirs.length, MOST))), pick);
    this.agentPicked = false;
    this.sample = null;
    if (this.mine?.headlines.every((headline) => SAMPLE.includes(headline))) this.offerList(null);
    return this.reset("New story, new list.");
  }

  /** The story changed. Whatever rested on words that are gone from it goes too: a strike, and the answer below. */
  recheck() {
    const holds = (quote) => quoted(quote, $("story").value);
    const back = this.struck.filter(({ headline, quote }) => !holds(quote) && this.putBack(headline));
    this.struck = this.struck.filter((one) => !back.includes(one));
    this.drawStruck();
    if (back.length || [...(this.sealed?.backing.values() ?? [])].some((quote) => quote && !holds(quote))) this.reset("Your story changed. Ask again.");
    const line = $("panel-says");
    if (line) line.textContent = this.storySays(this.sealed.backing.get(this.answer.run));
    this.label();
  }

  storySays(quote) {
    return `Your story says: “${sentence(quote, $("story").value)}”`;
  }

  /** Return a struck headline to the list, unless it is there already. Returns its row, or null when the list is full. */
  putBack(headline) {
    const there = this.rows().find(({ text }) => meant([headline], text.value));
    if (there) return there;
    const empty = this.rows().find(({ text }) => !tidy(text.value));
    if (empty) empty.text.value = headline;
    else if (!this.addRow(headline)) return null;
    this.typed = true;
    return empty ?? this.rows().at(-1);
  }

  /** Offer the visitor's own list back while the agent's is on the page. */
  offerList(mine) {
    this.mine = mine;
    $("own-list").hidden = !mine;
  }

  /** One question at a time, the visitor's or the agent's, so neither overwrites the other. */
  lock() {
    const on = Boolean(this.busy || this.asking || this.sent);
    $("ask").setAttribute("aria-disabled", on);
    $("agent-ask").setAttribute("aria-disabled", on);
    return on;
  }

  /** What the agent's button does now: check the list, or write one when there is none. */
  label() {
    const check = this.draft().listed_headlines.length > 1;
    if (!this.early) $("agent-ask").textContent = this.busy ? "Agent at work…" : check ? "Let the agent check them" : "Let the agent write some";
    return check ? CHECK : "Find a headline for my draft.";
  }

  /** Give the list to the agent. Without a key, take the visitor to where the key goes. */
  hand() {
    if (this.lock()) return undefined;
    if (!this.chatSettled) {
      this.early = true;
      $("agent-ask").textContent = "Getting the agent ready…";
      return undefined;
    }
    if (this.say) {
      this.clearBars();
      this.sealed = null;
      this.answer = null;
      return this.send(this.label());
    }
    $("assistant").querySelectorAll("details").forEach((part) => { part.open = true; });
    $("assistant").scrollIntoView();
    return document.querySelector("#ns-key")?.focus({ preventScroll: true });
  }

  /** Give the agent one message. The chat checks its settings before it starts, so hold the buttons until then. */
  send(message) {
    this.show("waiting", el("p", "", "Your agent is reading the story."));
    const sent = {};
    this.sent = sent;
    this.lock();
    setTimeout(() => { if (this.sent === sent) this.turn(false); }, 30000);
    this.say(message);
  }

  /** The chat has loaded, or failed to. Pick up a press of the button that came before it. */
  settled() {
    this.chatSettled = true;
    const early = this.early;
    this.early = false;
    this.turn(false);
    if (early) this.hand();
  }

  /** The assistant started or finished answering. A turn that ends with no answer must not look like it is still going. */
  turn(active) {
    if (!active) this.task = null;
    else if (!this.busy) this.task = this.told?.();
    this.busy = active;
    this.sent = null;
    this.lock();
    this.label();
    // The visitor's own question to the panel needs no agent, so a chat that ends says nothing about it.
    if (active || this.asking || !["waiting", "asking"].includes($("panel").dataset.state)) return;
    const line = el("p", "", this.answer ? "The agent stopped before it had a new angle. " : "The agent stopped before the panel answered. ");
    line.append(Object.assign(el("a", "", "See what it said."), { href: "#assistant" }));
    // It had written the list and picked. The button below needs no agent, so the visitor can finish the job.
    this.show("failed", line, ...(this.sealed && !this.answer ? [el("p", "", "The list and the pick are above. Press Ask the panel to finish.")] : []));
  }

  /**
   * The agent wants to contact the panel. Ask here, beside the list it would send. The chat's
   * own card asks the same thing, and an answer in either place settles both.
   */
  consent(request, answer) {
    const exact = this.sealed && straight(request) === straight(requestFor(this.sealed));
    const what = exact
      ? [el("p", "", `Your agent wants to send this site the ${this.sealed.headlines.length} headlines above and ${this.agentPicked ? "its" : "your"} pick. Not your story.`)]
      : [el("p", "", "Your agent wants to send this site a message:"), el("p", "message", request)];
    const buttons = el("div", "buttons");
    for (const [label, choice] of [["Allow", "allow"], ["Decline", "decline"]]) {
      buttons.append(this.button(label, () => { $("panel-body").focus({ preventScroll: true }); answer(choice); }));
    }
    this.show("waiting", ...what, buttons);
  }

  /** What the visitor decided, wherever they decided it. */
  consented(choice) {
    if (choice === "decline") return this.show("failed", el("p", "answer", "Not asked"), el("p", "", "You declined, so this pick is unchecked."));
    return this.show("asking", el("p", "", "Contacting the other site…"));
  }

  /** Saving an AI key reloads the page. This tab keeps the draft and the list until it closes. */
  keep() {
    const { current_headline: headline, story, listed_headlines: ideas, visitors_pick, agents_pick } = this.draft();
    const { agentPicked, struck, mine, typed, answered } = this;
    const kept = { headline, story, ideas, pick: visitors_pick ?? agents_pick, agentPicked, says: [...this.says], wrote: [...this.wrote], struck, mine, typed, answered, sample: Boolean(this.sample) };
    try { sessionStorage.setItem("story-desk", JSON.stringify(kept)); } catch { /* storage is off */ }
  }

  restore() {
    let kept = null;
    this.sample = { headline: tidy($("headline").defaultValue), story: $("story").defaultValue.trim() };
    try { kept = JSON.parse(sessionStorage.getItem("story-desk")); } catch { /* storage is off */ }
    if (!kept) return this.list(SAMPLE);
    this.agentPicked = Boolean(kept.agentPicked);
    this.says = new Map(kept.says);
    this.wrote = new Set(kept.wrote);
    this.struck = kept.struck ?? [];
    this.typed = kept.typed;
    this.answered = kept.answered ?? [];
    this.offerList(kept.mine ?? null);
    if (!kept.sample) this.sample = null;
    $("headline").value = kept.headline;
    $("story").value = kept.story;
    this.list([...kept.ideas, "", ""].slice(0, Math.max(2, kept.ideas.length)), kept.pick);
    return this.ownStory();
  }

  list(headlines, pick = null) {
    $("ideas").querySelectorAll(".idea").forEach((row) => row.remove());
    for (const headline of headlines) this.addRow(headline, headline === pick);
    this.drawStruck();
    this.label();
  }

  addRow(headline, picked = false) {
    const number = this.rows().length + 1;
    if (number > MOST) return false;
    const row = el("div", "idea");
    const radio = Object.assign(el("input"), { type: "radio", name: "pick", checked: picked });
    radio.setAttribute("aria-label", `Pick headline ${number}`);
    const text = Object.assign(el("textarea"), { rows: 1, maxLength: LONGEST, value: headline });
    text.setAttribute("aria-label", `Headline ${number}`);
    const score = Object.assign(el("span", "score"), { id: `score-${number}` });
    text.setAttribute("aria-describedby", score.id);
    row.append(radio, text, score);
    $("ideas").append(row);
    $("add-idea").hidden = number >= MOST;
    return true;
  }

  rows() {
    return [...$("ideas").querySelectorAll(".idea")].map((row) => ({ row, radio: row.querySelector("input"), text: row.querySelector("textarea") }));
  }

  /** A changed list has no commitment and no answer. */
  reset(why = "Your list changed. Ask again.") {
    if (!this.sealed) return;
    this.sealed = null;
    this.answer = null;
    this.asking = null;
    this.lock();
    this.clearBars();
    this.show("idle", el("p", "", why));
  }

  clearBars() {
    $("scale").hidden = true;
    for (const { row } of this.rows()) {
      row.classList.remove("scored", "winner");
      row.querySelector(".score").textContent = "";
    }
  }

  /** The page, as the agent's get_draft sees it. */
  look() {
    this.read = this.signature();
    return this.draft();
  }

  /** Everything a visitor can have typed or picked, to tell whether it moved since the agent looked. */
  signature() {
    const { current_headline, story, listed_headlines, visitors_pick } = this.draft();
    return JSON.stringify([current_headline, story, listed_headlines, visitors_pick]);
  }

  draft() {
    const rows = this.rows().filter(({ text }) => tidy(text.value));
    const picked = tidy(rows.find(({ radio }) => radio.checked)?.text.value) || null;
    return {
      current_headline: tidy($("headline").value),
      story: $("story").value.trim(),
      listed_headlines: rows.map(({ text }) => tidy(text.value)),
      visitors_pick: this.agentPicked ? null : picked,
      agents_pick: this.agentPicked ? picked : null,
      struck_headlines: this.struck.map(({ headline, quote }) => ({ headline, story_says: quote })),
      panel_answer: this.answer,
      panel_link: PANEL.page,
    };
  }

  /** Headlines the agent dropped because the story says otherwise. The visitor can overrule it. */
  drawStruck() {
    $("struck").replaceChildren(...this.struck.map((one) => {
      const item = el("li");
      const says = quoted(one.quote, $("story").value) && this.storySays(one.quote);
      const note = el("span");
      note.setAttribute("role", "status");
      const keep = this.button("Keep it anyway", () => {
        const row = this.putBack(one.headline);
        if (!row) {
          note.textContent = `The list holds ${MOST}. Clear one you don’t want, then keep this.`;
          return;
        }
        this.struck = this.struck.filter((other) => other !== one);
        item.remove();
        this.reset();
        this.label();
        row.text.focus();
        this.keep();
      });
      keep.className = "plain";
      keep.setAttribute("aria-label", `Keep it anyway: ${one.headline}`);
      item.append(el("b", "unseen", "Struck out:"), el("del", "", one.headline), el("span", "", says || "Your story no longer says why."), note, keep);
      return item;
    }));
  }

  /**
   * Lock in a list and one pick before the panel is asked. Each of the agent's headlines brings the
   * story's own words behind it. Words the story does not have are not shown.
   */
  commit(list, pick, { byAgent = true, struck = [] } = {}) {
    if (!byAgent) return this.lockIn(seal(list, pick), { byAgent });
    if (this.read !== this.signature()) {
      return { ok: false, reason: "The page has changed since you read it, or you have not read it yet. Call website_get_draft, then build the list from what it says now." };
    }
    const { story, current_headline: current, listed_headlines: listed, visitors_pick: picked } = this.draft();
    // A strike lasts until the visitor keeps the headline or types it again, or the story changes under it.
    const earlier = this.struck.filter(({ headline }) => !meant(listed, headline));
    const page = [...listed, ...(current ? [current] : []), ...earlier.map(({ headline }) => headline)];
    const dropped = strike(struck, story, page);
    if (!dropped.ok) return dropped;
    dropped.struck.push(...earlier.filter(({ headline }) => !dropped.struck.some((one) => one.headline === headline)));
    const out = dropped.struck.map(({ headline }) => headline);
    const mine = (text) => meant(listed, text) ?? meant(page, text) ?? tidy(text);
    let sent = { headlines: list.map((one) => mine(one.headline)), pick: mine(pick) };
    const both = out.find((headline) => meant(sent.headlines, headline));
    if (both) return { ok: false, reason: `You struck “${both}”, so leave it out of headlines and do not pick it. If that leaves fewer than 2, write a true one in its place.` };
    if (this.checking()) {
      sent = checkOnly(sent, { current, listed, picked, struck: out });
      if (like(sent.left_out, sent.pick)) return { ok: false, reason: "The visitor asked you to check their headlines, not to write any. Pick one of theirs." };
    }
    const sealed = seal(sent.headlines, sent.pick);
    if (!sealed.ok) return sealed;
    const theirPick = Boolean(picked && like([picked], sealed.pick));
    const open = this.open(sealed.headlines);
    if (!theirPick && !open.includes(sealed.pick)) {
      return { ok: false, reason: `The panel has already scored “${sealed.pick}”, and it was not the pick then. A pick made after the answer is not a check. Pick ${open.map((headline) => `“${headline}”`).join(" or ")}.` };
    }
    this.agentPicked = !theirPick;
    this.says = new Map(list.map((one) => [mine(one.headline), tidy(one.story_says)]));
    this.wrote = new Set(sealed.headlines.filter((headline) => this.wrote.has(headline) || !like(page, headline)));
    this.struck = dropped.struck;
    const lost = listed.some((headline) => !like([...sealed.headlines, ...out], headline));
    if (lost && (this.typed || !this.mine)) this.offerList({ headlines: listed, pick: picked });
    this.typed = false;
    const changes = [
      sent.left_out?.length && "The visitor asked for a check, so the headlines you wrote are not on the page.",
      sent.put_back?.length && "The ones you left out are back on it. Strike a headline only with the story’s words.",
      theirPick && !like([mine(pick)], sealed.pick) && "The visitor marked the pick, so it stays.",
    ].filter(Boolean);
    return { ...this.lockIn(sealed, { byAgent, news: dropped.struck.length - earlier.length }), ...(changes.length && { headlines: sealed.headlines, changed: changes.join(" ") }) };
  }

  /** Show a sealed list with its pick, as the question the panel will get. */
  lockIn(sealed, { byAgent, news = 0 }) {
    if (!sealed.ok) return sealed;
    const story = $("story").value;
    const backing = new Map(sealed.headlines.map((headline) => [headline, quoted(this.says.get(headline), story)]));
    this.sealed = { ...sealed, whose: this.agentPicked ? "the agent’s" : "your", backing };
    this.answer = null;
    this.asking = null;
    if (byAgent) {
      this.list(sealed.headlines, sealed.pick);
      this.rows().forEach(({ row }, i) => { row.classList.add("dealt"); row.style.setProperty("--turn", i); });
      this.read = this.signature();
      this.keep();
      this.lock();
    } else {
      this.clearBars();
    }
    const cut = news > 0 ? `The agent struck out ${news === 1 ? "one headline" : `${news} headlines`}. ` : "";
    this.show(byAgent ? "waiting" : "idle", el("p", "", `${cut}${this.agentPicked ? "The agent" : "You"} picked “${sealed.pick.replace(/\.$/, "")}”. The panel hasn’t been asked yet.`));
    return { ok: true, pick: sealed.pick, request: requestFor(sealed) };
  }

  /** The page's own button: the marked pick, whoever made it, and no AI model. */
  async ask() {
    if (this.lock()) return undefined;
    const rows = this.rows().filter(({ text }) => tidy(text.value));
    const picked = rows.find(({ radio }) => radio.checked);
    if (!picked) return this.show("idle", el("p", "", "Pick the one you’d run first. Then the panel answers."));
    const sealed = this.commit(rows.map(({ text }) => text.value), picked.text.value, { byAgent: false });
    if (!sealed.ok) return this.show("idle", el("p", "", sealed.reason));
    const asked = this.sealed;
    const args = { kind: "article_headline", headlines: asked.headlines, your_pick: asked.pick };
    // A visitor who edits the list while the panel reads has moved on. Its answer is about the old one.
    const tell = (news) => { if (this.sealed === asked) this.hear({ ...news, args }); };
    this.asking = asked;
    this.lock();
    this.show("asking", el("p", "", "Contacting the other site…"));
    try {
      tell({ state: "answered", result: await askPanel(args, () => tell({ state: "reading" })) });
    } catch (error) {
      tell({ state: "failed", error });
    } finally {
      if (this.asking === asked) this.asking = null;
      this.lock();
    }
    return undefined;
  }

  /** Why the agent may not send this to the panel, or null. Only the list and pick on the page may cross. */
  refuse(args) {
    if (!this.sealed) return "Nothing is committed on Story Desk yet, so nothing was sent.";
    if (sameQuestion(this.sealed, args)) return null;
    return `Nothing was sent. Story Desk committed another question. Use these headlines and this pick, word for word: ${JSON.stringify({ kind: "article_headline", headlines: this.sealed.headlines, your_pick: this.sealed.pick })}`;
  }

  /** What the panel is doing, for the visitor's own question and for the assistant's. */
  hear({ state, args, result, error }) {
    if (state === "reading") return this.show("asking", el("p", "", `Reading ${args.headlines.length} headlines… The first time, it loads a 40 MB reader model.`));
    if (state === "failed") {
      console.error("The panel did not answer", error);
      return this.show("failed", el("p", "answer", "No answer"), el("p", "", "The panel’s site didn’t answer, so this pick is unchecked."));
    }
    if (!result.ok) return this.show("failed", el("p", "answer", "The panel won’t judge these"), el("p", "", result.reason));
    // Whoever asked has seen the answer, even when the page has moved on and does not show it.
    this.answered.push({ headlines: args.headlines, pick: args.your_pick });
    this.keep();
    if (!this.sealed) return this.show("failed", el("p", "answer", "Your draft has changed"), el("p", "", "The panel answered the old question, so its answer isn’t shown. Ask again."));
    if (!sameQuestion(this.sealed, args)) {
      return this.show("failed", el("p", "answer", "Not the same question"), el("p", "", "The panel was asked about a different list or pick from the one committed here, so its answer isn’t shown."));
    }
    const { whose, backing } = this.sealed;
    const answer = inOurWords(this.sealed, result);
    const { verdict, run, instead_of, right_percent, ranking } = answer;
    this.answer = { verdict, run, instead_of, right_percent, ranking };
    for (const { row, text } of this.rows()) {
      const mine = ranking.find(({ headline }) => headline === tidy(text.value));
      if (!mine) continue;
      row.style.setProperty("--share", `${mine.score}%`);
      row.classList.add("scored");
      row.classList.toggle("winner", verdict !== "toss_up" && mine.headline === run);
      row.querySelector(".score").textContent = mine.score;
    }
    $("scale").hidden = false;
    const { lead, run: clear, why } = words(answer, whose);
    const says = backing.get(run) && Object.assign(el("p", "", this.storySays(backing.get(run))), { id: "panel-says" });
    const buttons = el("div", "buttons");
    const offers = [[run, clear ? "Use this headline" : `Use ${whose} pick`], ...(verdict === "switch" ? [[this.sealed.pick, `Use ${whose} pick`]] : [])];
    for (const [headline, label] of offers) {
      if (tidy($("headline").value) === headline) continue;
      const use = this.button(label, () => this.use(headline));
      use.dataset.use = headline;
      buttons.append(use);
    }
    if (!clear && this.say) {
      buttons.append(this.button("Try a new angle", () => { if (!this.lock()) this.send("Too close to call. Go back to the story, find a really different angle, and check it."); }));
    }
    return this.show("answered", el("p", "", lead), ...(clear ? [el("p", "answer", clear)] : []), ...(says ? [says] : []), el("p", "", why), el("p", "source", "It hasn’t read your story, so check that the line is true. It learned from one publisher’s tests, 2013 to 2015."), ...(buttons.firstChild ? [buttons] : []));
  }

  button(label, act) {
    const button = Object.assign(el("button", "", label), { type: "button" });
    button.addEventListener("click", act);
    return button;
  }

  /** Put one of the listed headlines on the draft. Undo waits beside the draft, and in the panel's box when that is where it was used. */
  use(headline) {
    const wanted = like(this.draft().listed_headlines, headline);
    if (!wanted) return { ok: false, reason: "That headline is not in the list on the page." };
    this.settle?.();
    const field = $("headline");
    const before = field.value;
    const offer = [...document.querySelectorAll("#panel [data-use]")].find((button) => button.dataset.use === wanted);
    const undo = () => {
      field.value = before;
      this.keep();
      this.settle();
      (offer?.isConnected ? offer : field).focus({ preventScroll: true });
    };
    const inPanel = this.button("Undo", undo);
    this.settle = () => {
      $("undo").hidden = true;
      if (offer) inPanel.replaceWith(offer);
      this.settle = null;
    };
    field.value = wanted;
    field.classList.remove("changed");
    void field.offsetWidth; // restart the highlight
    field.classList.add("changed");
    this.keep();
    $("undo").hidden = false;
    $("undo").onclick = undo;
    if (offer) {
      const focused = document.activeElement === offer;
      offer.replaceWith(inPanel);
      if (focused) inPanel.focus({ preventScroll: true });
    }
    return { ok: true, headline: wanted };
  }

  show(state, ...nodes) {
    $("panel").dataset.state = state;
    $("panel-body").replaceChildren(...nodes);
  }
}

export const App = { desk: new Desk() };
if (typeof window !== "undefined") App.desk.start();
