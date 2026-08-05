export function weightTrend(items = [], days = 7) {
  if (!Array.isArray(items) || items.length < 2) return null;
  const latest = items[0];
  const latestTime = new Date(latest.date).getTime();
  if (!Number.isFinite(latestTime)) return null;
  const cutoff = latestTime - days * 24 * 60 * 60 * 1000;
  const previous = [...items]
    .reverse()
    .find((item) => {
      const time = new Date(item.date).getTime();
      return Number.isFinite(time) && time >= cutoff && item.id !== latest.id;
    });
  if (!previous) return null;
  return Number(latest.weight) - Number(previous.weight);
}

export function formatTrend(value, formatNumber) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "None";
  if (value === 0) return "0.0 lb";
  const formatted = typeof formatNumber === "function"
    ? formatNumber(value, 1)
    : value.toFixed(1);
  return `${value > 0 ? "+" : ""}${formatted} lb`;
}

export function sortBodyweightAscending(items = []) {
  return [...items].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
