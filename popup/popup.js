import {
  displayNameFromState,
  formatNumber,
  formatTime,
  freshnessLabel,
  normalizeUsage,
  quotaLabel,
  tokenLabel
} from '../src/shared.js';

const elements = {
  dashboardView: document.querySelector('#dashboardView'),
  settingsView: document.querySelector('#settingsView'),
  accountLabel: document.querySelector('#accountLabel'),
  statusPill: document.querySelector('#statusPill'),
  focusPercent: document.querySelector('#focusPercent'),
  focusBar: document.querySelector('#focusBar'),
  riskLabel: document.querySelector('#riskLabel'),
  notice: document.querySelector('#notice'),
  noticeText: document.querySelector('#noticeText'),
  todayPercent: document.querySelector('#todayPercent'),
  todayBar: document.querySelector('#todayBar'),
  todayRemaining: document.querySelector('#todayRemaining'),
  todayRequests: document.querySelector('#todayRequests'),
  weekPercent: document.querySelector('#weekPercent'),
  weekBar: document.querySelector('#weekBar'),
  weekRemaining: document.querySelector('#weekRemaining'),
  weekTokens: document.querySelector('#weekTokens'),
  packageLevel: document.querySelector('#packageLevel'),
  totalQuota: document.querySelector('#totalQuota'),
  balance: document.querySelector('#balance'),
  cacheState: document.querySelector('#cacheState'),
  lastFetched: document.querySelector('#lastFetched'),
  nextRefresh: document.querySelector('#nextRefresh'),
  refreshButton: document.querySelector('#refreshButton'),
  refreshButtonLabel: document.querySelector('#refreshButtonLabel'),
  openSettingsButton: document.querySelector('#openSettingsButton'),
  backButton: document.querySelector('#backButton'),
  tokenInput: document.querySelector('#tokenInput'),
  refreshSelect: document.querySelector('#refreshSelect'),
  saveButton: document.querySelector('#saveButton'),
  clearButton: document.querySelector('#clearButton'),
  rawJson: document.querySelector('#rawJson')
};

let currentState = null;
let currentSettings = null;
let clockTimer = 0;

function send(type, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response?.ok) {
        reject(new Error(response?.error || '操作失败'));
        return;
      }

      resolve(response.data);
    });
  });
}

function setText(node, value) {
  if (node) node.textContent = value ?? '-';
}

function percentText(value) {
  return `${Math.round(Number(value) || 0)}%`;
}

function toneForPercent(percent) {
  if (percent >= 90) return 'danger';
  if (percent >= 70) return 'warn';
  return 'good';
}

function riskText(percent) {
  if (percent >= 90) return '高风险';
  if (percent >= 70) return '需要关注';
  return '正常';
}

function applyProgress(bar, percent) {
  const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
  bar.style.width = `${safePercent}%`;
  bar.classList.toggle('warn', safePercent >= 70 && safePercent < 90);
  bar.classList.toggle('danger', safePercent >= 90);
}

function updateActionBadge(today, state) {
  if (typeof chrome === 'undefined' || !chrome.action || !state?.data) return;

  const percent = Math.round(Number(today?.percent) || 0);
  const text = percent >= 100 ? '99+' : String(percent);
  const color = percent >= 90 ? '#dc2626' : percent >= 70 ? '#d97706' : '#059669';
  const titlePercent = percent >= 100 ? '100%' : `${percent}%`;
  const title = `今日 Codex 用量 ${titlePercent}${state.fetchedAt ? `，更新于 ${new Date(state.fetchedAt).toLocaleTimeString('zh-CN')}` : ''}`;

  void chrome.action.setBadgeText({ text });
  void chrome.action.setBadgeBackgroundColor({ color });
  void chrome.action.setTitle({ title });
}

function statusInfo(state, today, week) {
  if (!currentSettings?.hasToken || state.phase === 'no-token') {
    return { text: '未配置', tone: 'danger', message: '请先在设置里保存 Bearer Token。' };
  }

  if (state.loading) {
    return { text: '刷新中', tone: 'neutral', message: '' };
  }

  if (state.phase === 'error') {
    return { text: '失败', tone: 'danger', message: state.error?.message || '接口请求失败。' };
  }

  if (state.phase === 'stale-cache') {
    return { text: '缓存', tone: 'warn', message: state.warning?.message || '接口不可用，正在显示上次成功数据。' };
  }

  if (!state.data) {
    return { text: '待刷新', tone: 'neutral', message: '点击刷新获取最新用量。' };
  }

  const worst = today.percent;
  return {
    text: riskText(worst),
    tone: toneForPercent(worst),
    message: worst >= 90 ? '用量接近上限，建议关注剩余额度。' : ''
  };
}

function updateNotice(info) {
  elements.notice.className = 'notice hidden';
  setText(elements.noticeText, '');

  if (!info.message) return;

  elements.notice.className = `notice ${info.tone === 'danger' ? 'danger' : 'warn'}`;
  setText(elements.noticeText, info.message);
}

function updateRefreshLabels() {
  if (!currentState) return;

  const fetchedLabel = currentState.fetchedAt
    ? `${formatTime(currentState.fetchedAt)} · ${freshnessLabel(currentState.fetchedAt)}`
    : '-';
  setText(elements.lastFetched, fetchedLabel);

  if (!currentState.nextRefreshAt) {
    setText(elements.nextRefresh, currentState.loading ? '刷新中' : '-');
    return;
  }

  const diffMs = new Date(currentState.nextRefreshAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) {
    setText(elements.nextRefresh, '-');
    return;
  }

  const seconds = Math.max(0, Math.ceil(diffMs / 1000));
  if (seconds <= 0) {
    setText(elements.nextRefresh, '即将刷新');
    return;
  }

  setText(elements.nextRefresh, seconds < 60 ? `${seconds} 秒后` : `${Math.ceil(seconds / 60)} 分钟后`);
}

function renderState(state) {
  currentState = state || {};
  const hasData = Boolean(currentState.data);
  const apiState = currentState.data?.state;
  const today = normalizeUsage(apiState?.userPackgeUsage);
  const week = normalizeUsage(apiState?.userPackgeUsage_week);
  const packageInfo = apiState?.package || {};
  const userAccountInfo = apiState?.userAccountInfo || {};
  const focusPercent = today.percent;
  const info = statusInfo(currentState, today, week);

  setText(elements.accountLabel, hasData ? displayNameFromState(apiState) : '等待数据');
  setText(elements.statusPill, info.text);
  elements.statusPill.className = `status-pill ${info.tone}`;
  updateNotice(info);

  setText(elements.focusPercent, hasData ? percentText(focusPercent) : '--%');
  setText(elements.riskLabel, hasData ? riskText(focusPercent) : '等待刷新');
  elements.riskLabel.className = `risk-label ${hasData ? toneForPercent(focusPercent) : 'neutral'}`;
  applyProgress(elements.focusBar, focusPercent);

  setText(elements.todayPercent, hasData ? percentText(today.percent) : '--%');
  setText(elements.todayRemaining, quotaLabel(today.remainingQuota));
  setText(elements.todayRequests, formatNumber(today.requestCount, 0));
  applyProgress(elements.todayBar, today.percent);

  setText(elements.weekPercent, hasData ? percentText(week.percent) : '--%');
  setText(elements.weekRemaining, quotaLabel(week.remainingQuota));
  setText(elements.weekTokens, tokenLabel(week.totalTokens));
  applyProgress(elements.weekBar, week.percent);

  setText(elements.packageLevel, packageInfo.package_level ? `L${packageInfo.package_level}` : '-');
  setText(elements.totalQuota, quotaLabel(packageInfo.total_quota || week.totalQuota || today.totalQuota));
  setText(elements.balance, quotaLabel(userAccountInfo.total_balance));
  setText(elements.cacheState, cacheStateLabel(currentState, packageInfo));

  updateRefreshLabels();
  updateActionBadge(today, currentState);
  elements.rawJson.textContent = currentState.data ? JSON.stringify(currentState.data, null, 2) : '暂无数据';
}

function cacheStateLabel(state, packageInfo) {
  if (state.phase === 'stale-cache') return '本地缓存';
  if (packageInfo.cache) return '接口缓存';
  if (state.phase === 'fresh') return '实时';
  return '-';
}

function renderSettings(settings) {
  currentSettings = settings || {};
  elements.refreshSelect.value = String(currentSettings.refreshSeconds || 60);
  elements.tokenInput.placeholder = currentSettings.hasToken ? '已保存，留空则不修改' : '粘贴 token 或 Bearer token';
}

function setBusy(busy) {
  elements.refreshButton.disabled = busy;
  elements.saveButton.disabled = busy;
  elements.clearButton.disabled = busy;
  setText(elements.refreshButtonLabel, busy ? '刷新中' : '刷新');
}

function showSettings() {
  elements.dashboardView.classList.add('hidden');
  elements.settingsView.classList.remove('hidden');
}

function showDashboard() {
  elements.settingsView.classList.add('hidden');
  elements.dashboardView.classList.remove('hidden');
}

async function load() {
  setBusy(true);
  try {
    const [settings, state] = await Promise.all([send('get-settings'), send('get-state')]);
    renderSettings(settings);
    renderState(state);
  } catch (error) {
    updateNotice({ tone: 'danger', message: error.message || '读取插件状态失败。' });
  } finally {
    setBusy(false);
  }
}

async function refresh() {
  setBusy(true);
  try {
    renderState({
      ...(currentState || {}),
      loading: true,
      phase: 'loading'
    });
    renderState(await send('refresh'));
  } catch (error) {
    updateNotice({ tone: 'danger', message: error.message || '刷新失败。' });
  } finally {
    setBusy(false);
  }
}

async function saveSettings() {
  setBusy(true);
  try {
    const payload = {
      refreshSeconds: Number(elements.refreshSelect.value)
    };

    if (elements.tokenInput.value.trim()) {
      payload.token = elements.tokenInput.value;
    }

    renderSettings(await send('save-settings', payload));
    elements.tokenInput.value = '';
    showDashboard();
    await refresh();
  } catch (error) {
    updateNotice({ tone: 'danger', message: error.message || '保存失败。' });
    showDashboard();
  } finally {
    setBusy(false);
  }
}

async function clearToken() {
  setBusy(true);
  try {
    renderSettings(await send('clear-token'));
    renderState(await send('get-state'));
    showDashboard();
  } catch (error) {
    updateNotice({ tone: 'danger', message: error.message || '清除失败。' });
    showDashboard();
  } finally {
    setBusy(false);
  }
}

function bindEvents() {
  elements.refreshButton.addEventListener('click', refresh);
  elements.saveButton.addEventListener('click', saveSettings);
  elements.clearButton.addEventListener('click', clearToken);
  elements.openSettingsButton.addEventListener('click', showSettings);
  elements.backButton.addEventListener('click', showDashboard);
}

function init() {
  bindEvents();
  clockTimer = window.setInterval(updateRefreshLabels, 1000);
  window.addEventListener('unload', () => window.clearInterval(clockTimer));
  void load();
}

init();
