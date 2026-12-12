import { runReview } from './review.mjs';
import { compareRuns, matchedInput } from './sensitivity.mjs';
import { ActionRegistry } from './runtime/actions.js';
import { registerRemoteActions } from './runtime/action-transport.js';

const params = new URLSearchParams(location.search);
if (params.has('target')) location.replace(`./spike/caller.html${location.search}`);
const $ = id => document.getElementById(id);
// Only a loopback build can select the second local test server. Published
// pages never use query parameters to select the editor's partner.
const port = Number(params.get('panelPort'));
const panel = location.hostname === '127.0.0.1' && Number.isInteger(port) && port >= 1024 && port <= 65535
  ? `http://127.0.0.1:${port}/` : 'https://startupbros-com.github.io/synthetic-panel-agent/';
$('panel').href = $('panel').textContent = panel;
const dialog = document.querySelector('dialog');
const subjects = [...document.querySelectorAll('main > section p')].map(p => p.lastChild.textContent.trim());
const omissions = [...$('omit').querySelectorAll('button')];
const buttons = [$('replay'), $('live').querySelector('button'), $('compare'), ...omissions];

function approve(purpose, origin, request = 'Only public network descriptions will be read.') {
  $('purpose').textContent = `${purpose} · ${origin}`;
  $('request').textContent = request;
  dialog.returnValue = 'decline';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'allow'), { once: true });
    dialog.showModal();
  });
}

async function replay(file = './interviews.json') {
  const response = await fetch(file);
  if (!response.ok) throw Error('Saved interviews unavailable.');
  return scoreOnPanel(matchedInput(await response.json(), subjects));
}

async function scoreOnPanel(input) {
  const manifest = await (await fetch(panel + 'agent-manifest.json', { credentials: 'omit', redirect: 'error' })).json();
  const registry = new ActionRegistry();
  const scope = { base: panel.slice(0, -1), network: 'synthetic_panel' };
  await registerRemoteActions(registry, scope, manifest);
  const entry = [...registry.entries.values()].find(e => e.name === 'score_reactions' && e.effect === 'read');
  if (!entry) throw Error('No shared scoring read.');
  const result = await entry.execute(input, { requestId: crypto.randomUUID() });
  return { input, result };
}

async function compareSaved(current, omit = null) {
  const output = $(omit ? 'subset' : 'contrast');
  buttons.forEach(b => b.disabled = true);
  output.textContent = omit ? 'Scoring four answers on the panel site…' : 'Re-scoring the earlier interviews…';
  try {
    const { result } = omit
      ? await scoreOnPanel(matchedInput(current.input, subjects, omit))
      : await replay('./earlier.json');
    const { before, after, change } = compareRuns(current.result, result);
    if (omit) {
      const name = omit[0].toUpperCase() + omit.slice(1);
      output.textContent = `All three: ${before}\nWithout ${name}: ${after}\n${change} This tests how much the mix of readers matters, not what customers will do.`;
    } else {
      output.textContent = `Earlier: ${after}\nShorter: ${before}\n${change} Same scorer, different AI answers. Neither run measures actual bookings.`;
    }
  } catch {
    output.textContent = 'The panel could not score these interviews. No comparison made.';
  } finally {
    buttons.forEach(b => b.disabled = false);
  }
}

async function run(live) {
  buttons.forEach(b => b.disabled = true);
  $('decision').hidden = true;
  $('state').textContent = live ? 'Waiting for permission…' : 'Scoring saved interviews on the panel origin…';
  try {
    let receipt;
    if (live) {
      let interviews = 0;
      const review = await runReview({ base: new URL('./', location.href).href, panel, subjects,
        model: $('model').value.trim(), router: `http://127.0.0.1:${$('port').valueAsNumber}/v1`, approve,
        report: (event, fields) => {
          if (event === 'directory') $('state').textContent = 'The editor is choosing a service from the directory…';
          if (event === 'remote_fetch' && fields.status === 'ok') $('state').textContent = 'Running Synthetic Panel on your model…';
          if (event === 'tool' && fields.name?.startsWith('persona_') && fields.status === 'ok') {
            interviews += 1;
            $('state').textContent = interviews === 6 ? 'Six interviews complete. Requesting scores…' : `${interviews} of 6 interviews complete…`;
          }
          if (event === 'bridge') $('state').textContent = 'Scores received. Checking the editor’s answer…';
        } });
      if (review.status !== 'scored') {
        $('state').textContent = 'No verified comparison. Nothing was sent to subscribers.';
        return;
      }
      receipt = review.receipt;
    } else receipt = await replay();
    const { input, result } = receipt;
    if (!result.ok || result.verdict !== 'comparable') throw Error('Not comparable.');
    $('state').textContent = live ? `Live run · six interviews · ${receipt.corrections} transcription corrections` : 'Saved AI interviews · scored now across two sites';
    // Show only receipt values. Model prose can contradict the scores or
    // optimize for opens rather than the shop's goal, completed bookings.
    const byId = new Map(input.variants.map(v => [v.id, v.copy]));
    $('headline').textContent = 'No proven winner. Test both.';
    $('comparison').replaceChildren(...result.ranking.map(row => {
      const line = document.createElement('span');
      line.style.display = 'block';
      line.textContent = `${row.variant_id}: ${row.score.toFixed(2)} / 5 · ${byId.get(row.variant_id)}`;
      return line;
    }));
    const reaction = input.reactions.find(r => /turnaround|how long|price/i.test(r.reaction)) || input.reactions[0];
    $('objection').textContent = `Synthetic reader · ${reaction.persona_id} on ${reaction.variant_id}: “${reaction.reaction}”`;
    $('experiment').textContent = 'Randomly split a real mailing list. Keep the email and send time the same. Compare completed bookings per delivered email, not just opens.';
    $('quotes').replaceChildren(...input.reactions.map(r => {
      const p = document.createElement('p');
      p.textContent = `${r.variant_id} · ${r.persona_id}: ${r.reaction}`;
      return p;
    }));
    $('responses').open = false;
    $('sensitivity').hidden = live;
    $('contrast').textContent = '';
    $('subset').textContent = '';
    $('compare').onclick = live ? null : () => compareSaved(receipt);
    for (const button of omissions) {
      button.onclick = live ? null : () => compareSaved(receipt, button.dataset.reader);
    }
    $('decision').hidden = false;
    $('headline').focus();
  } catch {
    $('state').textContent = live ? 'No result. Check your local model, browser access and the panel connection.' : 'No score. Check the connection to the panel and try again.';
  } finally {
    buttons.forEach(b => b.disabled = false);
  }
}
$('replay').onclick = () => run(false);
$('live').onsubmit = event => { event.preventDefault(); run(true); };
