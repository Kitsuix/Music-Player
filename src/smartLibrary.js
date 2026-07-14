export function duplicateKey(track) {
  const clean = (value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return [clean(track.title), clean(track.artist), Math.round((track.duration || 0) / 3)].join("|");
}

function matchesRule(track, rule, context) {
  if (rule?.rules) return evaluateRules([track], rule, context).length > 0;
    const value = rule.field === "liked" ? (context.likedTrackIds ?? []).includes(track.id)
      : rule.field === "played" ? (context.history ?? []).includes(track.id)
      : rule.field === "available" ? track.availability !== "missing"
      : track[rule.field];
    if (rule.operator === "contains") return String(value ?? "").toLowerCase().includes(String(rule.value).toLowerCase());
    if (rule.operator === "equals") return String(value ?? "").toLowerCase() === String(rule.value).toLowerCase();
    if (rule.operator === "gte") return rule.field === "dateAdded" ? new Date(value).getTime() >= new Date(rule.value).getTime() : Number(value) >= Number(rule.value);
    if (rule.operator === "lte") return rule.field === "dateAdded" ? new Date(value).getTime() <= new Date(rule.value).getTime() : Number(value) <= Number(rule.value);
    if (rule.operator === "is") return Boolean(value) === Boolean(rule.value);
    if (rule.operator === "before") return new Date(value).getTime() < new Date(rule.value).getTime();
    if (rule.operator === "after") return new Date(value).getTime() > new Date(rule.value).getTime();
    return true;
}

export function evaluateRules(tracks, rulesOrGroup, context = {}) {
  const group = Array.isArray(rulesOrGroup) ? { match: "all", rules: rulesOrGroup } : (rulesOrGroup ?? { match: "all", rules: [] });
  const rules = group.rules ?? [];
  return tracks.filter((track) => (group.match === "any" ? rules.some((rule) => matchesRule(track, rule, context)) : rules.every((rule) => matchesRule(track, rule, context))));
}

export function findDuplicateGroups(tracks) {
  const groups = new Map();
  tracks.forEach((track) => groups.set(duplicateKey(track), [...(groups.get(duplicateKey(track)) ?? []), track]));
  return [...groups.values()].filter((group) => group.length > 1);
}

export function resolveTrack(track, overrides = {}) {
  const override = overrides[track.id] ?? {};
  const resolved = { ...track, ...override };
  if (override.artist) resolved.artists = override.artist.split(",").map((value) => value.trim()).filter(Boolean);
  return resolved;
}

export function recommendDuplicate(group) {
  return [...group].sort((a, b) => {
    const score = (track) => (track.availability === "missing" ? -100 : 0) + (track.metadataCompleteness ?? 0) * 10 + (track.bitrate ?? 0) / 1000;
    return score(b) - score(a) || (b.duration ?? 0) - (a.duration ?? 0);
  })[0] ?? null;
}
