import type { TD } from "../../store/useAppStore";
// Poll votes reference indices in the ORIGINAL options array, not the shuffled display order.
export function pollView(p: TD) {
  const options: TD[] = Array.isArray(p.options) ? p.options : [];
  const fallback = options.map((_, i) => i);
  const order =
    Array.isArray(p.option_order) &&
    p.option_order.length === options.length &&
    new Set(p.option_order).size === options.length &&
    p.option_order.every(
      (i: number) => Number.isInteger(i) && i >= 0 && i < options.length,
    )
      ? (p.option_order as number[])
      : fallback;
  const chosen = fallback.filter((i) => options[i].is_chosen);
  return {
    options,
    order,
    chosen,
    multiple: p.allows_multiple_answers === true,
    canVote:
      !p.is_closed &&
      !p.vote_restriction_reason &&
      (!chosen.length || p.allows_revoting === true),
    canSeeResults: p.can_see_results === true,
  };
}
