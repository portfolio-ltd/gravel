"use client"

import { Suspense, useEffect, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { CheckCircle2, Cpu, HardDrive, Loader2, Lock, Mic, Palette, Settings, Trash2, User } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/contexts/AuthContext"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useApiKeys, useSaveApiKeys, useUpdateMe } from "@/hooks/useUsers"
import { useMeta } from "@/hooks/useSdlc"
import AppearanceSettings from "@/components/settings/AppearanceSettings"
import DataSettings from "@/components/settings/DataSettings"
import UpdateSettings from "@/components/settings/UpdateSettings"
import EngineSettings from "@/components/settings/EngineSettings"
import QuestionSettings from "@/components/settings/QuestionSettings"
import NotificationSettings from "@/components/settings/NotificationSettings"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm"
import { Field, Input, SecretInput, Select } from "@/components/ui/form"
import { Page, PageHeader, SectionCard } from "@/components/ui/page"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { isDesktop } from "@/lib/connection"
import { DICTATION_LANGUAGES, SYSTEM_DICTATION_NOTE, dictationNote, dictationUnsupportedNote, getSpeechRecognition, hasSystemDictation } from "@/lib/dictation"
import { apiKeyChanges, errorText, PROVIDERS, providerLabel, type ProviderKey } from "@/lib/labels"
import { cn, getInitials } from "@/lib/utils"

const TABS = ["engine", "data", "appearance", "profile"] as const
type Tab = (typeof TABS)[number]

type Provider = (typeof PROVIDERS)[number]

/**
 * One provider's key. A saved key is shown masked as text, with Remove; the
 * field below it is always empty and takes a new value, so the masked text is
 * never something a person types onto.
 */
function KeyField({ provider, saved, value, onChange, onRemove, busy }: {
  provider: Provider
  /** The saved key as the API masks it, or null when none is saved */
  saved: string | null
  value: string
  onChange: (v: string) => void
  onRemove: () => void
  busy: boolean
}) {
  const { label, placeholder, url } = provider
  return (
    <Field
      label={`${label} API key`}
      hint={saved
        ? "Type a new key and save to replace the saved one."
        : <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">Get a key from {label} ↗</a>}
    >
      {saved && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
          <span className="text-xs text-muted-foreground">Saved</span>
          <code className="min-w-0 flex-1 truncate font-mono text-xs" aria-label={`Saved ${label} API key, masked`}>{saved}</code>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onRemove}
            className="h-7 shrink-0 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive">
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </Button>
        </div>
      )}
      <SecretInput
        label={saved ? `New ${label} API key` : `${label} API key`}
        placeholder={saved ? "New key" : placeholder}
        value={value}
        onChange={onChange}
      />
    </Field>
  )
}

function ModelsTab() {
  const { prefs, update } = usePreferences()
  const { data: meta } = useMeta()
  const { data: masked } = useApiKeys()
  const saveKeys = useSaveApiKeys()
  const confirm = useConfirm()
  // Only what was typed here: saved keys are never put into the fields
  const [typed, setTyped] = useState<Partial<Record<ProviderKey, string>>>({})

  const configured = new Set<string>(PROVIDERS.filter((p) => masked?.[p.key]).map((p) => p.key))
  const selected = prefs.defaultModel ?? meta?.default_model

  async function handleSaveKeys(e: React.FormEvent) {
    e.preventDefault()
    const changes = apiKeyChanges(typed)
    const count = Object.keys(changes).length
    if (!count) { toast.info("No new keys to save"); return }
    try {
      await saveKeys.mutateAsync(changes)
      setTyped({})
      toast.success(count === 1 ? "API key saved" : "API keys saved")
    } catch (err) {
      toast.error(errorText(err, "Could not save the API keys"))
    }
  }

  async function handleRemoveKey(provider: Provider) {
    const ok = await confirm({
      title: `Remove the ${provider.label} API key?`,
      description: `Gravel deletes its saved copy. The key itself stays valid at ${provider.label} until you revoke it there.`,
      confirmLabel: "Remove",
      destructive: true,
    })
    if (!ok) return
    try {
      await saveKeys.mutateAsync(apiKeyChanges({}, [provider.key]))
      toast.success(`${provider.label} API key removed`)
    } catch (err) {
      toast.error(errorText(err, "Could not remove the API key"))
    }
  }

  return (
    <div className="space-y-5">
      <SectionCard
        title="API keys"
        description="Used when your AI engine is an API key, and to draft tasks from a PRD and for PRD chat. Without a key or an AI CLI, Gravel only produces placeholder output."
      >
        <div className="mb-4 flex items-start gap-3 rounded-lg border bg-muted/40 px-3.5 py-3">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">
            Keys are stored encrypted in your data folder and only ever shown masked. They are used when your engine is
            set to API key.
          </p>
        </div>
        <form onSubmit={handleSaveKeys} className="space-y-4">
          {PROVIDERS.map((p) => (
            <KeyField
              key={p.key}
              provider={p}
              saved={masked?.[p.key] || null}
              value={typed[p.key] ?? ""}
              onChange={(v) => setTyped((k) => ({ ...k, [p.key]: v }))}
              onRemove={() => handleRemoveKey(p)}
              busy={saveKeys.isPending}
            />
          ))}
          <div className="flex justify-end">
            <Button type="submit" disabled={saveKeys.isPending}>
              {saveKeys.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save keys
            </Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title="Default model" description="Preselected when you create a project. Each project can override it.">
        <div className="grid gap-2 sm:grid-cols-2">
          {(meta?.models ?? []).map((m) => {
            const active = selected === m.id
            const ready = configured.has(m.provider)
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => update({ defaultModel: m.id === meta?.default_model ? null : m.id })}
                aria-pressed={active}
                className={cn(
                  "flex items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left transition-all",
                  active ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40",
                )}
              >
                <span className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                  active ? "border-primary" : "border-muted-foreground/40",
                )}>
                  {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold">{m.label}</span>
                    {m.id === meta?.default_model && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Default</span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{m.note}</span>
                  <span className={cn("mt-1 block text-[11px]", ready ? "text-success" : "text-muted-foreground")}>
                    {providerLabel(m.provider)} · {ready ? "key configured" : "no key yet"}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </SectionCard>
    </div>
  )
}

function VoiceInputSettings() {
  const { prefs, update } = usePreferences()
  // Read after mount: the page is prerendered, where neither the app nor a recogniser exists
  const [env, setEnv] = useState<{ supported: boolean; desktop: boolean; system: boolean } | null>(null)
  useEffect(() => { setEnv({ supported: getSpeechRecognition() !== null, desktop: isDesktop(), system: hasSystemDictation() }) }, [])

  if (env?.system) {
    return (
      <SectionCard title="Voice input" description="Speak instead of typing in the text boxes for requests, comments, answers, notes and PRDs. Gravel records nothing.">
        <p className="flex max-w-xl items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {SYSTEM_DICTATION_NOTE}
        </p>
      </SectionCard>
    )
  }

  return (
    <SectionCard
      title="Voice input"
      description={env && !env.supported
        ? "Speak instead of typing: a microphone button in the text boxes for requests, comments, answers, notes and PRDs, where speech recognition is available."
        : `Text boxes for requests, comments, answers, notes and PRDs have a microphone button.${env ? ` ${dictationNote(env.desktop)}` : ""}`}
    >
      <div className="max-w-md space-y-4">
        <Field
          label="Dictation language"
          hint={<>English only for now. Want another language? <a className="underline hover:text-foreground" href="https://github.com/portfolio-ltd/gravel/issues" target="_blank" rel="noopener noreferrer">Open or upvote an issue</a>.</>}
        >
          <Select value={prefs.dictationLang} onChange={(e) => update({ dictationLang: e.target.value })} aria-label="Dictation language">
            {DICTATION_LANGUAGES.map((lang) => <option key={lang.code} value={lang.code}>{lang.label}</option>)}
          </Select>
        </Field>
        {env?.supported && env.desktop && (
          <p className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Permission is under System Settings → Privacy &amp; Security → Microphone and → Speech Recognition, entry “Gravel”.
          </p>
        )}
        {env && !env.supported && (
          <p className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {dictationUnsupportedNote(env.desktop)}
          </p>
        )}
      </div>
    </SectionCard>
  )
}

function ProfileTab() {
  const { user } = useAuth()
  const updateUser = useUpdateMe()
  const [name, setName] = useState(user?.name ?? "")
  useEffect(() => { setName(user?.name ?? "") }, [user])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    try {
      await updateUser.mutateAsync({ name: name.trim() })
      toast.success("Profile updated")
    } catch (err) {
      toast.error(errorText(err, "Could not update your profile"))
    }
  }

  return (
    <div className="space-y-5">
    <SectionCard title="Profile">
      <div className="mb-6 flex items-center gap-4">
        <Avatar className="h-14 w-14">
          <AvatarFallback className="bg-primary/15 text-lg font-semibold text-primary">{getInitials(user?.name ?? "U")}</AvatarFallback>
        </Avatar>
        <div>
          <p className="font-semibold">{user?.name}</p>
        </div>
      </div>
      <form onSubmit={save} className="max-w-md space-y-4">
        <Field label="Your name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" disabled={updateUser.isPending || !name.trim()}>
          {updateUser.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save profile
        </Button>
      </form>
    </SectionCard>
    <VoiceInputSettings />
    </div>
  )
}

function SettingsContent() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const requested = params.get("tab") as Tab | null
  const tab: Tab = requested && TABS.includes(requested) ? requested : "engine"

  return (
    <Page>
      <PageHeader icon={<Settings className="h-4 w-4" />} title="Settings" description="Your AI engine, your data and backups, and how Gravel looks." />
      <Tabs value={tab} onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })}>
        <TabsList className="mb-5">
          <TabsTrigger value="engine" className="gap-1.5"><Cpu className="h-3.5 w-3.5" /> AI engine</TabsTrigger>
          <TabsTrigger value="data" className="gap-1.5"><HardDrive className="h-3.5 w-3.5" /> Your data</TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5"><Palette className="h-3.5 w-3.5" /> Appearance</TabsTrigger>
          <TabsTrigger value="profile" className="gap-1.5"><User className="h-3.5 w-3.5" /> Profile</TabsTrigger>
        </TabsList>
        <TabsContent value="data" className="space-y-5"><DataSettings /><UpdateSettings /></TabsContent>
        <TabsContent value="appearance"><AppearanceSettings /></TabsContent>
        <TabsContent value="engine" className="space-y-5"><EngineSettings /><QuestionSettings /><NotificationSettings /><ModelsTab /></TabsContent>
        <TabsContent value="profile"><ProfileTab /></TabsContent>
      </Tabs>
    </Page>
  )
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsContent />
    </Suspense>
  )
}
