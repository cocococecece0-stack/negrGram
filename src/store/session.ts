export type Session = { slot: number; generation: string };
export type SessionEvent<T> = { session: Session; payload: T };

export function sessionOf(
  value: Record<string, unknown> | undefined,
): Session | null {
  const slot = value?.slot;
  const generation = value?.generation;
  return typeof slot === "number" &&
    [1, 2, 3].includes(slot) &&
    typeof generation === "string" &&
    generation.length > 0
    ? { slot, generation }
    : null;
}

export function sameSession(a: Session | null, b: Session | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.slot === b.slot &&
    a.generation === b.generation
  );
}
