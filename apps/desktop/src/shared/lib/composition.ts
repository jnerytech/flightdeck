/**
 * Whether a key press belongs to an IME or dead-key composition in progress: it is for the
 * composition (a pt-BR accent, a candidate list), never for the handler of the field (#5269).
 */
export function composing(event: Readonly<{ isComposing: boolean; keyCode: number }>): boolean {
  return event.isComposing || event.keyCode === 229;
}
