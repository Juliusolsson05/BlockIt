export const HOLD_MS = 20_000;
export const DEFAULTS = {
  enabled: true,
  rule: 'I do not want any slop, I only want content relevant for business',
  postRule: 'Only interesting posts that share knowledge. No slop',
  minMinutes: 10,
  leaveSeconds: 10,
  // About two screens on YouTube: enough to find one good video, too few to browse.
  feedLimit: 24,
  hideExtras: true,
  // The list next to a video. Off, because it is made to keep you there; when on,
  // it goes through the rule like any other list.
  showRelated: false,
};
