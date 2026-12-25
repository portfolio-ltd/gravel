"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePreferences } from "@/contexts/PreferencesContext"
import {
  describeDictationError,
  DICTATION_NOT_STARTED,
  DICTATION_START_TIMEOUT_MS,
  getSpeechRecognition,
  splitResults,
  type SpeechRecognitionLike,
} from "@/lib/dictation"

export interface Dictation {
  /** False where the window has no Web Speech API (the microphone buttons hide themselves). */
  supported: boolean
  listening: boolean
  /** The phrase currently being recognised; cleared once it is final. */
  interim: string
  start: () => void
  stop: () => void
  toggle: () => void
}

/**
 * Speech → text for one input. `onText` receives each final phrase; the
 * caller appends it to its value (see `appendTranscript`). The recogniser of
 * the window Gravel runs in does the work, in the language chosen under
 * Settings → Profile.
 */
export function useDictation(onText: (text: string) => void, onError?: (message: string) => void): Dictation {
  const { prefs } = usePreferences()
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState("")
  const recognizer = useRef<SpeechRecognitionLike | null>(null)
  const startTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onTextRef = useRef(onText)
  const onErrorRef = useRef(onError)
  onTextRef.current = onText
  onErrorRef.current = onError

  useEffect(() => { setSupported(getSpeechRecognition() !== null) }, [])

  const clearStartTimer = useCallback(() => {
    if (startTimer.current) clearTimeout(startTimer.current)
    startTimer.current = null
  }, [])

  // Stop the microphone when the input unmounts
  useEffect(() => () => {
    clearStartTimer()
    recognizer.current?.abort()
    recognizer.current = null
  }, [clearStartTimer])

  const stop = useCallback(() => {
    recognizer.current?.stop()
  }, [])

  const start = useCallback(() => {
    const Ctor = getSpeechRecognition()
    if (!Ctor || recognizer.current) return
    const rec = new Ctor()
    rec.lang = prefs.dictationLang
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    rec.onstart = () => {
      clearStartTimer()
      setListening(true)
    }
    rec.onresult = (event) => {
      const { final, interim: partial } = splitResults(event)
      if (final) onTextRef.current(final)
      setInterim(partial)
    }
    rec.onerror = (event) => {
      clearStartTimer()
      // "aborted" is us stopping; "no-speech" just ends the session quietly
      if (event.error !== "aborted" && event.error !== "no-speech") onErrorRef.current?.(describeDictationError(event.error))
    }
    rec.onend = () => {
      clearStartTimer()
      // A recogniser given up on earlier must not clear the one that replaced it
      if (recognizer.current === rec) recognizer.current = null
      setListening(false)
      setInterim("")
    }
    recognizer.current = rec
    try {
      rec.start()
    } catch {
      recognizer.current = null
      onErrorRef.current?.(describeDictationError("unknown"))
      return
    }
    // A recogniser that signals nothing at all (no start, error or end) would leave the button dead:
    // the next click would only call stop(). Give it up, so the next click starts again, and say why.
    clearStartTimer()
    startTimer.current = setTimeout(() => {
      startTimer.current = null
      if (recognizer.current !== rec) return
      rec.onstart = rec.onresult = rec.onerror = rec.onend = null
      try { rec.abort() } catch { /* it never started */ }
      recognizer.current = null
      setListening(false)
      setInterim("")
      onErrorRef.current?.(describeDictationError(DICTATION_NOT_STARTED))
    }, DICTATION_START_TIMEOUT_MS)
  }, [prefs.dictationLang, clearStartTimer])

  const toggle = useCallback(() => {
    if (recognizer.current) stop()
    else start()
  }, [start, stop])

  return { supported, listening, interim, start, stop, toggle }
}
