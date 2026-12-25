import { describe, it, expect } from "vitest"
import {
  appendTranscript,
  DEFAULT_DICTATION_LANGUAGE,
  describeDictationError,
  DICTATION_LANGUAGES,
  DICTATION_NOT_STARTED,
  DICTATION_START_TIMEOUT_MS,
  dictationNote,
  dictationPermissionHint,
  dictationUnsupportedNote,
  getSpeechRecognition,
  hasSystemDictation,
  isDictationLanguage,
  splitResults,
} from "./dictation"

describe("appendTranscript", () => {
  it("fills an empty field with the spoken text", () => {
    expect(appendTranscript("", "  hello world ")).toBe("hello world")
  })
  it("separates spoken text from typed text with one space", () => {
    expect(appendTranscript("Ship it", "tomorrow")).toBe("Ship it tomorrow")
    expect(appendTranscript("Ship it ", "tomorrow")).toBe("Ship it tomorrow")
  })
  it("continues directly after a newline", () => {
    expect(appendTranscript("## Context\n", "we need exports")).toBe("## Context\nwe need exports")
  })
  it("ignores empty transcripts", () => {
    expect(appendTranscript("keep", "   ")).toBe("keep")
  })
})

describe("splitResults", () => {
  function result(transcript: string, isFinal: boolean) {
    return { 0: { transcript, confidence: 1 }, length: 1, isFinal, item: () => ({ transcript, confidence: 1 }) }
  }
  it("separates final text from the interim guess, starting at resultIndex", () => {
    const results = [result("old ", true), result("approve the plan", true), result("and ship", false)]
    const event = { resultIndex: 1, results: results as unknown as SpeechRecognitionResultList }
    expect(splitResults(event)).toEqual({ final: "approve the plan", interim: "and ship" })
  })
})

describe("languages", () => {
  it("offers English only, with the default included", () => {
    expect(DICTATION_LANGUAGES.every((lang) => lang.code.startsWith("en-"))).toBe(true)
    expect(isDictationLanguage(DEFAULT_DICTATION_LANGUAGE)).toBe(true)
    expect(isDictationLanguage("fr-FR")).toBe(false)
    expect(isDictationLanguage(undefined)).toBe(false)
  })
})

describe("environment", () => {
  it("reports no recognizer outside a browser", () => {
    expect(getSpeechRecognition()).toBeNull()
  })
  it("explains blocked microphones and falls back to a generic message", () => {
    expect(describeDictationError("not-allowed")).toMatch(/Microphone access/)
    expect(describeDictationError("something-new")).toMatch(/Dictation failed/)
  })
  it("uses the browser wording outside the desktop app by default", () => {
    // No window here, so this is not the desktop app
    expect(describeDictationError("not-allowed")).toBe(describeDictationError("not-allowed", false))
    expect(describeDictationError("not-allowed", false)).toMatch(/this site in your browser/)
    expect(dictationNote()).toBe(dictationNote(false))
  })
})

describe("wording in the desktop app", () => {
  const CODES = ["not-allowed", "service-not-allowed", DICTATION_NOT_STARTED, "audio-capture", "network", "language-not-supported", "no-speech", "aborted", "anything"]

  it("points at System Settings when access is refused", () => {
    for (const code of ["not-allowed", "service-not-allowed"]) {
      const text = describeDictationError(code, true)
      expect(text).toContain("System Settings → Privacy & Security → Microphone")
      expect(text).toContain("Speech Recognition")
      expect(text).toContain("“Gravel”")
    }
  })
  it("never talks about a browser or a site", () => {
    for (const code of CODES) expect(describeDictationError(code, true)).not.toMatch(/browser|this site|Chrome|Safari|Edge|Firefox/i)
    for (const text of [dictationNote(true), dictationPermissionHint(true), dictationUnsupportedNote(true)]) {
      expect(text).not.toMatch(/browser|this site|Chrome|Safari|Edge|Firefox/i)
    }
  })
  it("says who turns speech into text, and that Gravel records nothing", () => {
    expect(dictationNote(true)).toBe("macOS turns your speech into text; Gravel records nothing.")
    expect(dictationNote(false)).toBe("Your browser turns your speech into text; Gravel records nothing.")
  })
  it("does not promise that speech stays on the computer", () => {
    for (const desktop of [true, false]) {
      expect(dictationNote(desktop)).not.toMatch(/stays|never leaves|on this computer|on-device|offline/i)
    }
  })
  it("explains hidden microphone buttons for each case", () => {
    expect(dictationUnsupportedNote(true)).toMatch(/not available in the Gravel window/)
    expect(dictationUnsupportedNote(false)).toMatch(/This browser has no speech recognition/)
  })
})

describe("voice input that never starts", () => {
  it("waits about four seconds", () => {
    expect(DICTATION_START_TIMEOUT_MS).toBe(4000)
  })
  it("says so, with the permission hint for where the app runs", () => {
    const desktop = describeDictationError(DICTATION_NOT_STARTED, true)
    expect(desktop).toMatch(/^Voice input did not start\./)
    expect(desktop).toContain(dictationPermissionHint(true))
    const browser = describeDictationError(DICTATION_NOT_STARTED, false)
    expect(browser).toMatch(/^Voice input did not start\./)
    expect(browser).toContain(dictationPermissionHint(false))
  })
})

describe("hasSystemDictation", () => {
  it("is true only where the desktop shell offers the system's dictation", () => {
    const g = globalThis as { window?: unknown }
    const before = g.window
    try {
      delete g.window
      expect(hasSystemDictation()).toBe(false)
      g.window = { gravel: { apiUrl: "", token: "" } }
      expect(hasSystemDictation()).toBe(false)
      g.window = { gravel: { apiUrl: "", token: "", dictation: "system" } }
      expect(hasSystemDictation()).toBe(true)
    } finally {
      if (before === undefined) delete g.window
      else g.window = before
    }
  })
})
