export function clampRefreshSeconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 60;
  return Math.min(3600, Math.max(30, Math.round(number)));
}

export function formatNumber(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  return new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits: digits
  }).format(number);
}

export function parsePercent(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const normalized = value.trim().replace('%', '');
  const number = Number(normalized);
  if (!Number.isFinite(number)) return 0;
  return number <= 1 ? number * 100 : number;
}

export function normalizeUsage(usage) {
  const safeUsage = usage && typeof usage === 'object' ? usage : {};
  const percent = parsePercent(safeUsage.used_percentage);
  return {
    totalQuota: Number(safeUsage.total_quota) || 0,
    remainingQuota: Number(safeUsage.remaining_quota) || 0,
    totalCost: Number(safeUsage.total_cost) || 0,
    requestCount: Number(safeUsage.request_count) || 0,
    totalTokens: Number(safeUsage.total_tokens) || 0,
    inputTokens: Number(safeUsage.input_tokens) || 0,
    outputTokens: Number(safeUsage.output_tokens) || 0,
    percent: Math.max(0, Math.min(100, percent))
  };
}

export function quotaLabel(value) {
  return formatNumber(value, 4);
}

export function tokenLabel(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  if (Math.abs(number) >= 1000000) return `${formatNumber(number / 1000000, 2)}M`;
  if (Math.abs(number) >= 1000) return `${formatNumber(number / 1000, 1)}K`;
  return formatNumber(number, 0);
}

export function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

export function freshnessLabel(value) {
  if (!value) return '';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  if (minutes <= 0) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.round(hours / 24)} 天前`;
}

export function displayNameFromState(state) {
  const user = state?.user;
  if (!user || typeof user !== 'object') return 'Codex 用量';
  return user.email || user.uid || 'Codex 用量';
}
