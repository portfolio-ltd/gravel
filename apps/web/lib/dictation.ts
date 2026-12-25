// Voice input (speech → text). Gravel records nothing and has no speech service of
// its own. In the desktop app on macOS the microphone buttons start the system's
// own Dictation in the text box next to them (the shell does it, see
// `startSystemDictation`): macOS listens and types the words. Elsewhere the Web
// Speech API of the window does the work. What either does with the audio is its
// own business, so the wording here never promises more than that.
// The language list below is for the Web Speech path; macOS uses its own setting.

import { isDesktop } from "./connection"

export interface DictationLanguage {
  code: string
  label: string
}

/** Languages offered in Settings. Add a locale here once it has been tested. */
export const DICTATION_LANGUAGES: readonly DictationLanguage[] = [
  { code: "en-US", label: "English (United States)" },
  { code: "en-GB", label: "English (United Kingdom)" },
  { code: "en-IN", label: "English (India)" },
  { code: "en-AU", label: "English (Australia)" },
]

export const DEFAULT_DICTATION_LANGUAGE = "en-US"

export function isDictationLanguage(code: unknown): code is string {
  return typeof code === "string" && DICTATION_LANGUAGES.some((lang) => lang.code === code)
}

// TypeScript's DOM lib declares the result types but not the recognizer
// itself (it is still vendor-prefixed in Chromium), so declare what we use.
export interface SpeechRecognitionLike extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
}

export interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechRecognitionResultList
}

export interface SpeechRecognitionErrorLike {
  error: string
  message?: string
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike

/** The recognizer constructor, or null when the window Gravel runs in has none. */
export function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/**
 * Split a recognition event into the text that is final (safe to insert) and
 * the interim guess still being revised.
 */
export function splitResults(event: SpeechRecognitionEventLike): { final: string; interim: string } {
  let final = ""
  let interim = ""
  for (let i = event.resultIndex; i < event.results.length; i++) {
    const result = event.results[i]
    const text = result[0]?.transcript ?? ""
    if (result.isFinal) final += text
    else interim += text
  }
  return { final: final.trim(), interim: interim.trim() }
}

/**
 * Append dictated text to what the user already typed: one space between
 * words, nothing extra after a newline or at the start of an empty field.
 */
export function appendTranscript(existing: string, transcript: string): string {
  const spoken = transcript.trim()
  if (!spoken) return existing
  if (!existing) return spoken
  if (/\s$/.test(existing)) return existing + spoken
  return `${existing} ${spoken}`
}

/** True where the shell starts the system's dictation for the page (the desktop app on macOS). */
export function hasSystemDictation(): boolean {
  return typeof window !== "undefined" && window.gravel?.dictation === "system"
}

const TEXT_BOXES = "textarea:not([disabled]):not([readonly]), input:not([disabled]):not([readonly])"
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "range", "color", "hidden", "image"])

/**
 * The text box a microphone button belongs to: the nearest one around it, looking
 * outwards from the button. Null when there is none.
 */
export function dictationField(button: Element): HTMLInputElement | HTMLTextAreaElement | null {
  for (let around = button.parentElement; around; around = around.parentElement) {
    const boxes = Array.from(around.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(TEXT_BOXES))
      .filter((box) => box.tagName === "TEXTAREA" || !NOT_TEXT.has((box as HTMLInputElement).type))
    // A big box for prose beats a one-line field that happens to share the container
    if (boxes.length > 0) return boxes.find((box) => box.tagName === "TEXTAREA") ?? boxes[0]
  }
  return null
}

/**
 * Puts the cursor at the end of `field` and asks the shell to start the system's
 * dictation there. The words arrive as ordinary typing, so the field's own change
 * handling picks them up.
 */
export function startSystemDictation(field: HTMLInputElement | HTMLTextAreaElement): void {
  field.focus()
  try {
    const end = field.value.length
    field.setSelectionRange(end, end)
  } catch { /* some input types have no selection */ }
  // Not a page: the shell reads this and cancels the navigation (apps/desktop/src-tauri/src/lib.rs)
  window.location.href = "gravel://dictate"
}

/** How long the recogniser gets to signal start, error or end before the attempt is given up. */
export const DICTATION_START_TIMEOUT_MS = 4000

/** The code `describeDictationError` takes when the recogniser stayed silent after `start()`. */
export const DICTATION_NOT_STARTED = "not-started"

/**
 * One line for tooltips and Settings: who turns the speech into text (macOS in
 * the desktop app, the browser otherwise), and that Gravel keeps none of it.
 */
export function dictationNote(desktop: boolean = isDesktop()): string {
  return desktop
    ? "macOS turns your speech into text; Gravel records nothing."
    : "Your browser turns your speech into text; Gravel records nothing."
}

/** What Settings says where the microphone buttons start macOS Dictation. */
export const SYSTEM_DICTATION_NOTE =
  "A microphone button starts macOS Dictation in the text box next to it, the same as Edit → Start Dictation. " +
  "Speak, then press Esc or Done. The first time, macOS asks to switch Dictation on; its language and shortcut " +
  "are under System Settings → Keyboard → Dictation."

/** Where the permission for the microphone is given. */
export function dictationPermissionHint(desktop: boolean = isDesktop()): string {
  return desktop
    ? "Allow “Gravel” under System Settings → Privacy & Security → Microphone and → Speech Recognition, then try again."
    : "Allow the microphone for this site in your browser and try again."
}

/** What Settings says when the microphone buttons are hidden because there is no recogniser. */
export function dictationUnsupportedNote(desktop: boolean = isDesktop()): string {
  return desktop
    ? "Voice input is not available in the Gravel window on this computer, so the microphone buttons are hidden."
    : "This browser has no speech recognition, so the microphone buttons are hidden. Chrome, Edge and Safari support it."
}

/**
 * A sentence for the toast when recognition stops with an error, or never
 * starts (`DICTATION_NOT_STARTED`). `desktop` picks the wording for the
 * desktop app over the wording for a browser.
 */
export function describeDictationError(code: string, desktop: boolean = isDesktop()): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return desktop
        ? `Gravel may not use the microphone or speech recognition. ${dictationPermissionHint(true)}`
        : "Microphone access was blocked. Allow it for this site in your browser and try again."
    case DICTATION_NOT_STARTED:
      return `Voice input did not start. ${dictationPermissionHint(desktop)}`
    case "audio-capture":
      return "No microphone was found."
    case "network":
      return desktop
        ? "Speech recognition reported a network problem. Check the connection and try again."
        : "Speech recognition needs a network connection in this browser."
    case "language-not-supported":
      return desktop
        ? "Speech recognition on this computer does not support the selected dictation language."
        : "This browser does not support the selected dictation language."
    case "no-speech":
      return "No speech was heard."
    case "aborted":
      return "Dictation stopped."
    default:
      return "Dictation failed. Try again or type instead."
  }
}
