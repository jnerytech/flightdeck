/** A key handler of the app that acts on Enter or Escape and never asks the composition helper. */
export type UnguardedKeyHandler = Readonly<{ line: number; site: string }>;

type CompositionAllowance = Readonly<{ count: number; reason: string }>;

export const COMPOSITION_ALLOWED: Readonly<Record<string, CompositionAllowance>> = {};

export function unguardedKeyHandlers(_source: string): UnguardedKeyHandler[] {
  return [];
}

export function unguardedByFile(_root: string): Record<string, UnguardedKeyHandler[]> {
  return {};
}

export function compositionProblems(
  _found: Readonly<Record<string, readonly UnguardedKeyHandler[]>>,
  _allowed: Readonly<Record<string, CompositionAllowance>>,
): string[] {
  return [];
}
