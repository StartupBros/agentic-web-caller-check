import { runReview } from './review.mjs';
import { compareRuns, matchedInput } from './sensitivity.mjs';
import { checkReceipt, compareInterviews, followUp, mentions, remainingMentions } from './experiment.mjs';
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
$('caller-origin').textContent = location.origin;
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
      const words = remainingMentions(current.input, omit);
      output.textContent = `All three: ${before}\nWithout ${name}: ${after}\n${change} ${words}\nThis check does not change the original six answers or your separate test plan.`;
    } else {
      output.textContent = `Earlier: ${after}\nShorter: ${before}\n${change} Same scorer, different AI answers. Neither run measures actual bookings.`;
    }
  } catch {
    output.textContent = 'The panel could not score these interviews. No comparison made.';
  } finally {
    buttons.forEach(b => b.disabled = false);
  }
}

function line(text, className = '') {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

function resetFollowUp() {
  $('plan').hidden = true;
  $('brief').replaceChildren();
  $('download').hidden = true;
  $('download').removeAttribute('href');
  $('scenario').onclick = null;
  $('follow').append($('plan'));
  $('objection').replaceChildren();
}

function showFollowUp(input) {
  const options = mentions(input);
  const choices = $('objection');
  let selected = '';
  function render(scenario) {
    const plan = followUp(input, selected, scenario);
    $('plan').hidden = !plan;
    $('brief').replaceChildren();
    $('download').hidden = true;
    $('download').removeAttribute('href');
    if (!plan) return;
    const blocked = plan.status === 'blocked';
    $('scenario').hidden = !blocked && scenario === 'shop';
    $('scenario').textContent = blocked ? 'Try a confirmed pickup example' : 'Return to unconfirmed pickup';
    $('scenario').onclick = () => render(blocked ? 'confirmed-pickup' : 'shop');
    const { persona_id, variant_id } = plan.evidence;
    $('brief').append(line(`${persona_id} on ${variant_id} · ${plan.question}`));
    if (blocked) {
      $('brief').append(line(`On hold. ${plan.missing}`));
      return;
    }
    $('brief').append(line(plan.shop_note), line(`Same subject for A and B: ${plan.subject}`),
      line(`A · ${plan.control}`, 'copy'), line(`B · ${plan.treatment}`, 'copy'),
      line(plan.design, 'note'), line(plan.outcome));
    $('download').href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(plan, null, 2))}`;
    $('download').hidden = false;
  }
  const rows = new Set(options.map(o => o.row));
  $('hint').textContent = rows.size
    ? 'We looked for words about price or timing. Read the quote before choosing a test. Select again to clear it.'
    : 'No price or timing match. Read the reactions before deciding what to ask.';
  if (!rows.size) rows.add(input.reactions[0]);
  for (const row of rows) {
    const who = `${row.persona_id} on ${row.variant_id}`;
    choices.append(line(`Synthetic reader · ${who}: “${row.reaction}”`));
    for (const { id, label } of options.filter(o => o.row === row)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `Check ${label}`;
      button.setAttribute('aria-label', `Check ${label} · ${who}`);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => {
        selected = selected === id ? '' : id;
        for (const b of choices.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', String(Boolean(selected)));
        button.after($('plan'));
        render('shop');
      };
      choices.append(button);
    }
  }
}

// Only compare consecutive successful live runs in this tab. No persistence.
let lastLive;
async function run(live) {
  buttons.forEach(b => b.disabled = true);
  $('decision').hidden = true;
  const previous = lastLive;
  lastLive = null;
  $('repeat').hidden = true;
  $('repeat').textContent = '';
  resetFollowUp();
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
    checkReceipt(receipt, subjects);
    if (live && previous) {
      $('repeat').textContent = compareInterviews(previous, receipt, subjects);
      $('repeat').hidden = false;
    }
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
    showFollowUp(input);
    if (live) lastLive = receipt;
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
