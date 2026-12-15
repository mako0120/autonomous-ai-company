// Studio local demo client. Talks only to same-origin /v1/* (contract v0.1.0-candidate).
const token = document.querySelector('meta[name="dev-token"]').content;
const auth = { authorization: `Bearer ${token}` };

const MESSAGES = {
  INVALID_REQUEST: '入力内容を確認してください（必須項目が空、または空白だけになっています）。',
  UNAUTHENTICATED: '認証できませんでした。ページを再読み込みしてください。',
  NOT_ENTITLED: 'このサービスは現在の利用プランに含まれていません。',
  PAID_DISABLED: '有料処理は無効になっています。',
  NOT_FOUND: '対象が見つかりませんでした。',
  IDEMPOTENCY_CONFLICT: '同じ操作が別の内容で送信されました。もう一度お試しください。',
  PAYLOAD_TOO_LARGE: '入力が長すぎます。内容を短くしてください。',
  QUOTA_EXHAUSTED: '利用回数の上限に達しました。',
  CAPACITY_EXHAUSTED: '現在は無料で処理できる上限に達しています。',
  SERVICE_UNAVAILABLE: '一時的に利用できません。少し待ってからお試しください。',
  NETWORK: 'サーバーに接続できませんでした。デモサーバーが起動しているか確認してください。',
  TIMEOUT: '処理に時間がかかっています。もう一度お試しください。',
  FAILED: '下書きを作成できませんでした。',
};
const OPERATIONS = { prompt: 'compose_prompt', career: 'draft_self_pr' };

// ---- tabs (WAI-ARIA tabs pattern, automatic activation) ----
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab, focus = true) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (e) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTab(tabs[(next + tabs.length) % tabs.length]);
  });
});

async function refreshQuota() {
  const el = document.getElementById('quota');
  try {
    const r = await fetch('/v1/entitlements', { headers: auth });
    const j = await r.json();
    el.textContent = r.ok ? `残り ${j.remainingUnits} 回 ・ 有料処理: ${j.paidEnabled ? '有効' : '無効'}` : MESSAGES[j.code] ?? MESSAGES.FAILED;
  } catch {
    el.textContent = MESSAGES.NETWORK;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runJob(service, input) {
  const body = JSON.stringify({ service, operation: OPERATIONS[service], requestedMode: 'free', input });
  const key = crypto.randomUUID();
  const post = await fetch('/v1/jobs', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': key }, body,
  });
  let job = await post.json();
  if (!post.ok) throw new Error(job.code);
  const deadline = Date.now() + 15000;
  while (!['SUCCEEDED', 'FAILED', 'OUTCOME_UNKNOWN'].includes(job.status)) {
    if (Date.now() > deadline) throw new Error('TIMEOUT');
    await sleep(150);
    const r = await fetch(`/v1/jobs/${encodeURIComponent(job.id)}`, { headers: auth });
    job = await r.json();
    if (!r.ok) throw new Error(job.code);
  }
  if (job.status !== 'SUCCEEDED') throw new Error('FAILED');
  return job.output;
}

// ---- panels ----
for (const panel of document.querySelectorAll('.panel')) {
  const service = panel.dataset.service;
  const form = panel.querySelector('form');
  const status = panel.querySelector('.status');
  const stale = panel.querySelector('.stale');
  const draft = panel.querySelector('.draft');
  const copy = panel.querySelector('.copy');
  const kind = panel.querySelector('.kind');
  const submit = form.querySelector('.primary');
  let generatedText = null; // last text produced by the engine
  let generatedFrom = null; // serialized input it was produced from

  const readInput = () => {
    const input = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      const v = el.value;
      if (el.required || v.trim()) input[el.name] = v;
    }
    return input;
  };
  const setStatus = (msg, isError = false) => {
    status.textContent = msg;
    status.classList.toggle('error', isError);
  };
  const updateStale = () => {
    stale.hidden = generatedFrom === null || JSON.stringify(readInput()) === generatedFrom;
  };

  form.addEventListener('input', updateStale);
  draft.addEventListener('input', () => { copy.disabled = !draft.value; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const missing = [...form.elements].filter((el) => el.required && !el.value.trim());
    for (const el of form.elements) if (el.required) el.setAttribute('aria-invalid', String(missing.includes(el)));
    if (missing.length) {
      setStatus(`必須項目を入力してください：${missing.map((el) => el.labels[0].firstChild.textContent.trim()).join('、')}`, true);
      missing[0].focus();
      return; // the current draft is kept
    }
    const editedByUser = generatedText !== null && draft.value !== generatedText && draft.value.trim() !== '';
    if (editedByUser && !confirm('編集した下書きを新しい下書きで置き換えます。よろしいですか？')) return;
    const input = readInput();
    submit.disabled = true;
    setStatus('作成中…');
    try {
      const output = await runJob(service, input);
      draft.value = output.text;
      generatedText = output.text;
      generatedFrom = JSON.stringify(input);
      copy.disabled = false;
      kind.textContent = output.executionKind === 'DETERMINISTIC_TEMPLATE' ? '種別：テンプレート（AI未使用）・評価：未実施' : '種別：AI生成・評価：未実施';
      setStatus('下書きを作成しました。内容を確認・編集してから使ってください。');
      updateStale();
      refreshQuota();
    } catch (err) {
      setStatus(MESSAGES[err.message] ?? (err instanceof TypeError ? MESSAGES.NETWORK : MESSAGES.FAILED), true);
    } finally {
      submit.disabled = false;
    }
  });

  panel.querySelector('.reset').addEventListener('click', () => {
    form.reset();
    for (const el of form.elements) el.removeAttribute('aria-invalid');
    updateStale();
    setStatus('入力をクリアしました（下書きは残っています）。');
  });

  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(draft.value);
      setStatus('下書きをコピーしました。');
    } catch {
      draft.select();
      setStatus('自動コピーできませんでした。選択された下書きを Ctrl+C でコピーしてください。', true);
    }
  });
}

refreshQuota();
