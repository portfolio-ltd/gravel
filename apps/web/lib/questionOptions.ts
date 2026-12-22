/**
 * Which of a question's options an answer starts from, if any.
 *
 * An answer is an option plus whatever the person adds after it ("On-device
 * only, decided by Priya"), so the match is on the start of the text. The
 * longest match wins, so "Cloud" does not light up for "Cloud with opt-in".
 */
export function pickedOption(answer: string, options: string[]): string | null {
  const text = answer.trim()
  let best: string | null = null
  for (const option of options) {
    if (!text.startsWith(option)) continue
    const next = text.charAt(option.length)
    if (next && /[\p{L}\p{N}]/u.test(next)) continue
    if (!best || option.length > best.length) best = option
  }
  return best
}
