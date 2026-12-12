import { matchedInput, compareRuns, pair } from './sensitivity.mjs';

// The desk owns the outcome and fictional shop notes. A quote is never a
// source for a price, a pickup promise or a choice of success metric.
const topics = {
  pickup: {
    label: 'pickup time',
    mention: /\b(?:turnaround|pick[- ]?up|how long|ready by)\b/i,
    question: 'Does stating the pickup time change bookings?',
    fact: 'Drop off Saturday and pick up by Monday at 5 pm.',
    missing: 'Ask the shop when a Saturday drop-off will be ready. Don’t promise a pickup time yet.',
  },
  price: {
    label: 'price',
    mention: /\b(?:price|cost|how much|pricing)\b/i,
    question: 'Does showing the tune-up price change bookings?',
    fact: 'A standard tune-up costs $65.',
  },
};

// The bridge echoes just the first 80 characters. Check those by pair, not
// rank or array position. Full quotes come from the exact submitted input.
export function checkReceipt({ input, result }, subjects) {
  matchedInput(input, subjects);
  pair(result); // require both valid, comparable scores
  if (result.n_samples !== 1 || result.per_reaction.length !== input.reactions.length) {
    throw Error('Incomplete score receipt.');
  }
  for (const { variant_id, persona_id, reaction } of input.reactions) {
    const row = result.per_reaction.find(r => r.variant_id === variant_id && r.persona_id === persona_id);
    if (!Number.isFinite(row?.score) || row.score < 1 || row.score > 5 || row.reaction_start !== reaction.slice(0, 80)) {
      throw Error('Interview does not match the score receipt.');
    }
  }
}

// This is a word index, not a sentiment classifier. Require an editorial
// choice after reading the whole quote, even when there's only one match.
export function mentions(input) {
  return Object.entries(topics).flatMap(([topic, { label, mention }]) => input.reactions
    .filter(r => mention.test(r.reaction))
    .map(r => ({ topic, label, id: `${topic}:${r.variant_id}:${r.persona_id}`, row: r })));
}

export function remainingMentions(input, omitted) {
  const matches = mentions(input);
  if (!matches.length) return '';
  const remaining = new Set(matches.filter(m => m.row.persona_id !== omitted).map(m => m.label));
  const lost = [...new Set(matches.map(m => m.label))].filter(label => !remaining.has(label));
  return [remaining.size ? `Still mentioned: ${[...remaining].join(', ')}.` : '',
    lost.length ? `No remaining word match: ${lost.join(', ')}.` : ''].filter(Boolean).join(' ');
}

export function followUp(input, selected, scenario) {
  if (!selected) return null;
  const choice = mentions(input).find(c => c.id === selected);
  if (!choice || !['shop', 'confirmed-pickup'].includes(scenario)) throw Error('Unknown follow-up.');
  const { topic, row: { persona_id, variant_id, reaction } } = choice;
  const { question, fact, missing } = topics[topic];
  const evidence = { persona_id, variant_id, reaction };
  if (topic === 'pickup' && scenario === 'shop') return { status: 'blocked', evidence, question, missing };
  const subject = input.variants.find(v => v.id === variant_id).copy;
  return {
    status: 'rehearsal',
    source: 'Fictional bike shop. The editor chose a synthetic quote, not customer evidence.',
    evidence, question, subject,
    shop_note: topic === 'pickup' ? 'Alternate scenario: pickup confirmed.' : 'Sample shop price list.',
    control: 'Book a Saturday tune-up.',
    treatment: `Book a Saturday tune-up. ${fact}`,
    design: 'Run separately from the subject test. Randomly split one list 50/50. Keep the subject, booking link, rest of the email and send time identical.',
    outcome: 'Compare completed bookings per delivered email within seven days. No predicted lift.',
  };
}

export function compareInterviews(previous, current, subjects) {
  checkReceipt(previous, subjects);
  checkReceipt(current, subjects);
  const { before, after, change } = compareRuns(previous.result, current.result);
  const changed = current.input.reactions.filter(row => !previous.input.reactions.some(r =>
    r.variant_id === row.variant_id && r.persona_id === row.persona_id && r.reaction === row.reaction));
  const names = changed.map(r => `${r.persona_id} on ${r.variant_id}`).join(', ');
  return `Previous: ${before}\nNow: ${after}\n${change} ${names ? `Changed answers: ${names}.` : 'All six answers are unchanged.'}`;
}
