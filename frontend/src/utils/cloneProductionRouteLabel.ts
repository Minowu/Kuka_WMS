const CLONE_SUFFIX_RE = /_v\d+_\d{2}-\d{2}$/i;

export function stripCloneSuffix(value: string): string {
  return value.replace(CLONE_SUFFIX_RE, '').trim();
}

export function formatCloneDate(date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}`;
}

export function buildCloneLabel(
  base: string,
  idx: number,
  dateLabel: string,
  maxLen: number,
): string {
  const suffix = `_v${idx}_${dateLabel}`;
  const cleaned = stripCloneSuffix(base);
  const maxBaseLen = Math.max(1, maxLen - suffix.length);
  return `${cleaned.slice(0, maxBaseLen)}${suffix}`;
}

export function nextCloneVersion(
  sourceVersion: number,
  existingRouteCodes: string[],
  sourceRouteCode: string,
  dateLabel: string,
): number {
  let idx = Math.max(1, (sourceVersion || 1) + 1);
  const existing = new Set(existingRouteCodes.map((code) => code.toUpperCase()));
  const base = stripCloneSuffix(sourceRouteCode);

  while (true) {
    const candidate = buildCloneLabel(base, idx, dateLabel, 50).toUpperCase();
    if (!existing.has(candidate)) {
      return idx;
    }
    idx += 1;
  }
}
