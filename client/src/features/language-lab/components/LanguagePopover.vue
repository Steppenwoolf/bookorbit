<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BookmarkPlus, Check, Columns2, Copy, Loader2, RefreshCw, Sparkles, X } from '@lucide/vue'
import { copyToClipboard } from '@/lib/clipboard'
import { listVocabularyDecks, saveVocabularyEntry, translateWithHub } from '../api/languageApi'
import { formatProviderLabel, loadLanguagePrefs, saveLanguagePrefs } from '../utils/languagePrefs'
import type { LanguageTranslateResponse, TranslateMode, VocabularyDeck } from '../types'

const props = withDefaults(
  defineProps<{
    visible: boolean
    text: string
    context?: string
    sourceLang?: string
    targetLang?: string
    bookId?: number
  }>(),
  {
    sourceLang: 'de',
    targetLang: '',
  },
)

const emit = defineEmits<{
  close: []
  openParallel: [payload: { text: string; context?: string; result: LanguageTranslateResponse | null }]
}>()

const initialPrefs = loadLanguagePrefs()
const loading = ref(false)
const error = ref<string | null>(null)
const result = ref<LanguageTranslateResponse | null>(null)
const copied = ref(false)
const savingVocab = ref(false)
const savedVocab = ref(false)
const currentMode = ref<TranslateMode>(initialPrefs.mode)
const activeTargetLang = ref<string>(props.targetLang || initialPrefs.targetLang)
const decks = ref<VocabularyDeck[]>([])
const selectedDeckId = ref<number | undefined>(initialPrefs.selectedDeckId)

async function loadDecks() {
  try {
    const res = await listVocabularyDecks(props.sourceLang)
    decks.value = res.decks
    if (!selectedDeckId.value || !res.decks.some((d) => d.id === selectedDeckId.value)) {
      selectedDeckId.value = res.decks.find((d) => d.isDefault)?.id ?? res.decks[0]?.id
    }
  } catch {
    // Non-blocking
  }
}

const providerLabel = computed(() => formatProviderLabel(result.value?.provider))

const hasGrammar = computed(() => {
  const r = result.value
  return Boolean(r && (r.article || r.lemma || r.plural || r.grammar_note))
})

async function runTranslate(mode: TranslateMode = currentMode.value) {
  const trimmed = props.text.trim()
  if (!trimmed) return
  currentMode.value = mode
  savedVocab.value = false
  saveLanguagePrefs({ targetLang: activeTargetLang.value, mode })
  loading.value = true
  error.value = null
  result.value = null
  try {
    result.value = await translateWithHub({
      text: trimmed,
      context: props.context,
      from: props.sourceLang,
      to: activeTargetLang.value,
      mode,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка перекладу'
  } finally {
    loading.value = false
  }
}

async function handleCopy() {
  if (!result.value?.translation) return
  const ok = await copyToClipboard(result.value.translation)
  if (!ok) return
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 1500)
}

function handleOpenParallel() {
  emit('openParallel', {
    text: props.text,
    context: props.context,
    result: result.value,
  })
}

async function handleSaveVocabulary() {
  if (!result.value || savingVocab.value) return
  savingVocab.value = true
  try {
    await saveVocabularyEntry({
      word: props.text.trim(),
      translation: result.value.translation,
      lemma: result.value.lemma,
      article: result.value.article,
      plural: result.value.plural,
      grammarNote: result.value.grammar_note,
      context: props.context,
      sourceLang: props.sourceLang,
      targetLang: activeTargetLang.value,
      bookId: props.bookId,
      deckId: selectedDeckId.value,
    })
    saveLanguagePrefs({ selectedDeckId: selectedDeckId.value })
    savedVocab.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося зберегти слово'
  } finally {
    savingVocab.value = false
  }
}

watch(
  () => [props.visible, props.text],
  ([vis]) => {
    if (vis) {
      const prefs = loadLanguagePrefs()
      activeTargetLang.value = props.targetLang || prefs.targetLang
      currentMode.value = prefs.mode
      void loadDecks()
      void runTranslate(currentMode.value)
    }
  },
)

onMounted(() => {
  if (props.visible && props.text.trim()) {
    void loadDecks()
    void runTranslate('auto')
  }
})
</script>

<template>
  <Teleport to="body">
    <template v-if="visible">
      <div class="fixed inset-0 z-[65]" @click="emit('close')" />
      <div
        class="fixed bottom-6 right-6 z-[66] flex max-h-[80vh] w-[26rem] max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-border bg-card p-4 text-card-foreground shadow-2xl"
        @mousedown.stop
        @click.stop
        @wheel.stop
      >
        <div class="mb-2 flex shrink-0 items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>Переклад</span>
            <span v-if="result" class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
              {{ providerLabel }}
            </span>
            <span v-if="result?.cached" class="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary"> кеш </span>
            <span v-if="result?.fallback" class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400"> резерв </span>
          </div>
          <button
            type="button"
            class="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Закрити"
            @click="emit('close')"
          >
            <X :size="14" />
          </button>
        </div>

        <p
          class="mb-2 max-h-24 shrink-0 overflow-y-auto overscroll-contain rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground"
        >
          {{ text }}
        </p>

        <div v-if="loading" class="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 :size="15" class="animate-spin text-primary" />
          <span>Перекладаю...</span>
        </div>

        <div v-else-if="error" class="space-y-2 py-2">
          <p class="text-xs text-destructive">{{ error }}</p>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
            @click="runTranslate(currentMode)"
          >
            <RefreshCw :size="12" />
            <span>Повторити</span>
          </button>
        </div>

        <div v-else-if="result" class="flex min-h-0 flex-1 flex-col gap-2.5">
          <div class="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain pr-1">
            <p class="whitespace-pre-wrap text-sm font-medium leading-relaxed text-foreground">
              {{ result.translation }}
            </p>

            <div v-if="hasGrammar" class="space-y-1 rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs">
              <div class="flex flex-wrap items-center gap-1.5">
                <span v-if="result.article" class="rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary">
                  {{ result.article }}
                </span>
                <span v-if="result.lemma" class="font-semibold text-foreground">
                  {{ result.lemma }}
                </span>
                <span v-if="result.plural" class="text-muted-foreground"> · мн.: {{ result.plural }} </span>
              </div>
              <p v-if="result.grammar_note" class="leading-relaxed text-muted-foreground">
                {{ result.grammar_note }}
              </p>
            </div>
          </div>

          <div class="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2">
            <div class="flex items-center gap-1.5">
              <button
                v-if="result.provider !== 'lm_studio'"
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted"
                @click="runTranslate('deep')"
              >
                <Sparkles :size="12" class="text-primary" />
                <span>Глибокий розбір</span>
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted"
                @click="handleOpenParallel"
              >
                <Columns2 :size="12" />
                <span>Паралельно</span>
              </button>
              <select
                v-if="decks.length > 0"
                v-model="selectedDeckId"
                class="max-w-[110px] truncate rounded-md border border-border bg-background px-1.5 py-1 text-[11px]"
                title="Словник для збереження"
                @change="saveLanguagePrefs({ selectedDeckId })"
              >
                <option v-for="d in decks" :key="d.id" :value="d.id">
                  {{ d.name }}
                </option>
              </select>
              <button
                type="button"
                :disabled="savingVocab"
                class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted disabled:opacity-60"
                @click="handleSaveVocabulary"
              >
                <Check v-if="savedVocab" :size="12" class="text-green-500" />
                <BookmarkPlus v-else :size="12" class="text-primary" />
                <span>{{ savedVocab ? 'Збережено' : 'У словник' }}</span>
              </button>
            </div>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[11px] font-medium hover:bg-muted/80"
              @click="handleCopy"
            >
              <Check v-if="copied" :size="12" class="text-green-500" />
              <Copy v-else :size="12" />
              <span>{{ copied ? 'Скопійовано' : 'Копіювати' }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </Teleport>
</template>
