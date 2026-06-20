import {
  API_MAX_ATTEMPTS,
  API_RETRY_DELAY_MS,
  API_TIMEOUT_MS,
  API_URL,
  DEFAULT_REFRESH_SECONDS,
  MAX_REFRESH_SECONDS,
  MIN_REFRESH_SECONDS,
  REFRESH_ALARM,
  STORAGE_KEYS
} from './constants.js';
import { clampRefreshSeconds, normalizeUsage } from './shared.js';

const defaultState = {
  phase: 'idle',
  loading: false,
  data: null,
  fetchedAt: null,
  error: null,
  warning: null,
  nextRefreshAt: null
};

let activeRefresh = null;

async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

async function setStorage(values) {
  return chrome.storage.local.set(values);
}

async function getSettings() {
  const values = await getStorage([STORAGE_KEYS.token, STORAGE_KEYS.refreshSeconds]);
  const token = typeof values[STORAGE_KEYS.token] === 'string' ? values[STORAGE_KEYS.token].trim() : '';
  const refreshSeconds = clampRefreshSeconds(values[STORAGE_KEYS.refreshSeconds] || DEFAULT_REFRESH_SECONDS);
  return {
    hasToken: Boolean(token),
    refreshSeconds
  };
}

async function getToken() {
  const values = await getStorage(STORAGE_KEYS.token);
  return typeof values[STORAGE_KEYS.token] === 'string' ? values[STORAGE_KEYS.token].trim() : '';
}

function makeError(message, code, status = null, body = null) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.body = body;
  return error;
}

function parseBodyText(bodyText) {
  try {
    return bodyText ? JSON.parse(bodyText) : null;
  } catch {
    return bodyText;
  }
}

function responseMessage(body, fallback) {
  return body && typeof body === 'object' && typeof body.msg === 'string' && body.msg.trim()
    ? body.msg
    : fallback;
}

async function delay(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      throw makeError(`接口请求超时（${Math.round(timeoutMs / 1000)} 秒）`, 'REQUEST_TIMEOUT');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function requestInfo(token) {
  const response = await fetchWithTimeout(
    API_URL,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        Authorization: `Bearer ${token}`,
        'Cache-Control': 'no-cache'
      },
      cache: 'no-store'
    },
    API_TIMEOUT_MS
  );

  const body = parseBodyText(await response.text());

  if (!response.ok) {
    throw makeError(responseMessage(body, `接口请求失败：HTTP ${response.status}`), 'HTTP_ERROR', response.status, body);
  }

  if (!body || typeof body !== 'object') {
    throw makeError('接口返回格式异常', 'BAD_RESPONSE', null, body);
  }

  if (Number(body.code) !== 0 && !body.state) {
    throw makeError(responseMessage(body, '接口返回业务错误'), 'API_ERROR', null, body);
  }

  return body;
}

function shouldRetry(error) {
  if (error?.code === 'REQUEST_TIMEOUT') return true;
  if (Number(error?.status) >= 500) return true;
  return !error?.status && error?.code !== 'NO_TOKEN' && error?.code !== 'API_ERROR' && error?.code !== 'BAD_RESPONSE';
}

async function fetchInfo() {
  const token = await getToken();
  if (!token) {
    throw makeError('请先配置 Bearer Token', 'NO_TOKEN');
  }

  let lastError;
  for (let attempt = 1; attempt <= API_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await requestInfo(token);
    } catch (error) {
      lastError = error;
      if (attempt >= API_MAX_ATTEMPTS || !shouldRetry(error)) {
        throw error;
      }
      await delay(API_RETRY_DELAY_MS);
    }
  }

  throw lastError;
}

async function getState() {
  const values = await getStorage(STORAGE_KEYS.state);
  return {
    ...defaultState,
    ...(values[STORAGE_KEYS.state] || {})
  };
}

async function saveState(nextState) {
  await setStorage({ [STORAGE_KEYS.state]: nextState });
  await updateBadge(nextState);
  return nextState;
}

function normalizeError(error) {
  return {
    code: error?.code || 'REQUEST_FAILED',
    message: error?.message || '请求失败',
    status: error?.status || null
  };
}

async function scheduleRefresh(refreshSeconds) {
  const seconds = clampRefreshSeconds(refreshSeconds || DEFAULT_REFRESH_SECONDS);
  const nextRefreshAt = new Date(Date.now() + seconds * 1000).toISOString();

  await chrome.alarms.clear(REFRESH_ALARM);
  await chrome.alarms.create(REFRESH_ALARM, {
    delayInMinutes: seconds / 60,
    periodInMinutes: Math.max(MIN_REFRESH_SECONDS / 60, seconds / 60)
  });

  const state = await getState();
  await saveState({
    ...state,
    nextRefreshAt
  });

  return seconds;
}

function badgeForState(state) {
  if (!state || state.phase === 'idle') {
    return { text: '', color: '#64748b', title: 'YLS Codex Monitor' };
  }

  if (state.loading) {
    return { text: '...', color: '#2563eb', title: '正在刷新 Codex 用量' };
  }

  if (state.phase === 'no-token') {
    return { text: 'SET', color: '#dc2626', title: '请先配置 Bearer Token' };
  }

  if (state.phase === 'error') {
    return { text: 'ERR', color: '#dc2626', title: state.error?.message || '刷新失败' };
  }

  if (state.phase === 'stale-cache') {
    return { text: 'OLD', color: '#d97706', title: state.warning?.message || '正在显示缓存数据' };
  }

  const apiState = state.data?.state;
  const today = normalizeUsage(apiState?.userPackgeUsage);
  const percent = Math.round(today.percent);
  const titlePercent = percent >= 100 ? '100%' : `${percent}%`;
  const text = percent >= 100 ? '99+' : String(percent);
  const color = percent >= 90 ? '#dc2626' : percent >= 70 ? '#d97706' : '#059669';
  return {
    text,
    color,
    title: `今日 Codex 用量 ${titlePercent}${state.fetchedAt ? `，更新于 ${new Date(state.fetchedAt).toLocaleTimeString('zh-CN')}` : ''}`
  };
}

async function updateBadge(state) {
  if (!chrome.action) return;
  const badge = badgeForState(state);
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.color });
  await chrome.action.setTitle({ title: badge.title });
}

async function refreshData() {
  if (activeRefresh) return activeRefresh;

  activeRefresh = performRefresh().finally(() => {
    activeRefresh = null;
  });

  return activeRefresh;
}

async function performRefresh() {
  const current = await getState();
  await saveState({
    ...current,
    phase: 'loading',
    loading: true,
    error: null
  });

  try {
    const data = await fetchInfo();
    await saveState({
      phase: 'fresh',
      loading: false,
      data,
      fetchedAt: new Date().toISOString(),
      error: null,
      warning: null,
      nextRefreshAt: null
    });
    const settings = await getSettings();
    await scheduleRefresh(settings.refreshSeconds);
    return await getState();
  } catch (error) {
    const normalizedError = normalizeError(error);
    const hasCachedData = Boolean(current.data);
    await saveState({
      ...current,
      phase: hasCachedData ? 'stale-cache' : normalizedError.code === 'NO_TOKEN' ? 'no-token' : 'error',
      loading: false,
      error: hasCachedData ? null : normalizedError,
      warning: hasCachedData ? normalizedError : null
    });
    const settings = await getSettings();
    await scheduleRefresh(settings.refreshSeconds);
    return await getState();
  }
}

async function saveSettings(payload) {
  const updates = {};

  if (Object.hasOwn(payload, 'token')) {
    const token = typeof payload.token === 'string' ? payload.token.trim() : '';
    if (token) {
      updates[STORAGE_KEYS.token] = token.replace(/^Bearer\s+/i, '').trim();
    } else {
      await chrome.storage.local.remove(STORAGE_KEYS.token);
    }
  }

  if (Object.hasOwn(payload, 'refreshSeconds')) {
    updates[STORAGE_KEYS.refreshSeconds] = Math.min(
      MAX_REFRESH_SECONDS,
      Math.max(MIN_REFRESH_SECONDS, clampRefreshSeconds(payload.refreshSeconds))
    );
  }

  if (Object.keys(updates).length) {
    await setStorage(updates);
  }

  const settings = await getSettings();
  await scheduleRefresh(settings.refreshSeconds);
  return settings;
}

async function clearToken() {
  await chrome.storage.local.remove(STORAGE_KEYS.token);
  const current = await getState();
  await saveState({
    ...current,
    phase: 'no-token',
    loading: false,
    error: {
      code: 'NO_TOKEN',
      message: '请先配置 Bearer Token',
      status: null
    },
    warning: null
  });
  return getSettings();
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(REFRESH_ALARM);
  if (existing) return;
  const settings = await getSettings();
  await scheduleRefresh(settings.refreshSeconds);
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    const settings = await getSettings();
    await scheduleRefresh(settings.refreshSeconds);
    await updateBadge(await getState());
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    const settings = await getSettings();
    await scheduleRefresh(settings.refreshSeconds);
    await updateBadge(await getState());
  })();
});

void ensureAlarm();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) {
    void refreshData();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  void (async () => {
    try {
      if (message?.type === 'get-settings') {
        sendResponse({ ok: true, data: await getSettings() });
        return;
      }

      if (message?.type === 'save-settings') {
        sendResponse({ ok: true, data: await saveSettings(message.payload || {}) });
        return;
      }

      if (message?.type === 'clear-token') {
        sendResponse({ ok: true, data: await clearToken() });
        return;
      }

      if (message?.type === 'get-state') {
        sendResponse({ ok: true, data: await getState() });
        return;
      }

      if (message?.type === 'refresh') {
        sendResponse({ ok: true, data: await refreshData() });
        return;
      }

      sendResponse({ ok: false, error: 'UNKNOWN_MESSAGE' });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error?.message || '请求失败'
      });
    }
  })();

  return true;
});
