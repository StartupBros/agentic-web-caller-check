// Only compare the same two subjects with one matched pair per reader.
const readers = ['alex', 'priya', 'jordan'];

export function matchedInput(input, subjects, omit = null) {
  if (input.stimulus_type !== 'email_subject' || subjects.length !== 2 || input.variants.length !== 2 ||
      input.variants.some((v, i) => v.id !== `v${i + 1}` || v.copy !== subjects[i])) {
    throw Error('Saved copy mismatch.');
  }
  const pairs = new Set(input.variants.flatMap(v => readers.map(id => `${v.id}:${id}`)));
  for (const { variant_id, persona_id, reaction } of input.reactions) {
    if (typeof variant_id !== 'string' || typeof persona_id !== 'string' ||
        typeof reaction !== 'string' || !reaction.trim() || !pairs.delete(`${variant_id}:${persona_id}`)) {
      throw Error('Invalid interview.');
    }
  }
  if (pairs.size) throw Error('Missing interview.');
  if (omit === null) return input;
  if (!readers.includes(omit)) throw Error('Unknown reader.');
  return { ...input, reactions: input.reactions.filter(r => r.persona_id !== omit) };
}

// Compare by subject ID, not array position. Declare ties at displayed precision.
export function compareRuns(baseline, alternative) {
  function pair(run) {
    if (!run.ok || run.verdict !== 'comparable' || run.ranking.length !== 2) throw Error('Not comparable.');
    const [a, b] = ['v1', 'v2'].map(id => {
      const score = run.ranking.find(r => r.variant_id === id)?.score;
      if (!Number.isFinite(score) || score < 1 || score > 5) throw Error('Bad score.');
      return score.toFixed(2);
    });
    return { label: `Saturday ${a} · Weekend ${b}`, order: Math.sign(Number(a) - Number(b)) };
  }
  const before = pair(baseline), after = pair(alternative);
  const change = !after.order ? 'The scores tie at this precision.'
    : !before.order ? 'The original scores tied at this precision.'
    : before.order !== after.order ? 'The order flipped.' : 'The order held.';
  return { before: before.label, after: after.label, change };
}
