<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, BookmarkPlus, Check, Columns2, Copy, Loader2, RefreshCw, X } from '@lucide/vue'
import { copyToClipboard } from '@/lib/clipboard'
import { saveVocabularyEntry, translateWithHub } from '../api/languageApi'
import { formatProviderLabel, loadLanguagePrefs, saveLanguagePrefs } from '../utils/languagePrefs'
import type { LanguageTranslateResponse, TranslateMode } from '../types'

const props = withDefaults(
  defineProps<{
    visible: boolean
    text: string
    context?: string
    initialResult?: LanguageTranslateResponse | null
    sourceLang?: string
    targetLang?: string
    bookId?: number
  }>(),
  {
    initialResult: null,
    sourceLang: 'de',
    targetLang: '',
  },
)

const emit = defineEmits<{
  close: []
  back: []
}>()

const TARGET_LANGUAGES = [
  { code: 'uk', label: 'Українська' },
  { code: 'en', label: 'English' },
  { code: 'pl', label: 'Polski' },
]

const initialPrefs = loadLanguagePrefs()
const mode = ref<TranslateMode>(initialPrefs.mode)
const selectedTargetLang = ref(props.targetLang || initialPrefs.targetLang)
const loading = ref(false)
const error = ref<string | null>(null)
const result = ref<LanguageTranslateResponse | null>(props.initialResult)
const copied = ref(false)
const savingVocab = ref(false)
const savedVocab = ref(false)
const providerLabel = computed(() => formatProviderLabel(result.value?.provider))

async function runTranslate() {
  const trimmed = props.text.trim()
  if (!trimmed) return
  savedVocab.value = false
  saveLanguagePrefs({ targetLang: selectedTargetLang.value, mode: mode.value })
  loading.value = true
  error.value = null
  try {
    result.value = await translateWithHub({
      text: trimmed,
      context: props.context,
      from: props.sourceLang,
      to: selectedTargetLang.value,
      mode: mode.value,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка перекладу'
  } finally {
    loading.value = false
  }
}

function selectMode(nextMode: TranslateMode) {
  mode.value = nextMode
  void runTranslate()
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
      targetLang: selectedTargetLang.value,
      bookId: props.bookId,
    })
    savedVocab.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося зберегти слово'
  } finally {
    savingVocab.value = false
  }
}

watch(
  () => [props.visible, props.text, props.initialResult],
  ([vis]) => {
    if (vis) {
      const prefs = loadLanguagePrefs()
      selectedTargetLang.value = props.targetLang || prefs.targetLang
      mode.value = prefs.mode
      result.value = props.initialResult
      if (!result.value || result.value.provider !== 'lm_studio') {
        void runTranslate()
      }
    }
  },
)
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="fixed inset-0 z-[70] flex items-end justify-center bg-scrim/60 p-4 sm:items-center" @click="emit('close')">
      <div
        class="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl"
        @click.stop
        @mousedown.stop
        @wheel.stop
      >
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              @click="emit('back')"
            >
              <ArrowLeft :size="14" />
              <span>Назад</span>
            </button>
            <Columns2 :size="16" class="text-primary" />
            <h3 class="text-sm font-semibold">Паралельний перегляд та аналіз</h3>
            <span v-if="result" class="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">
              {{ providerLabel }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="inline-flex rounded-lg border border-border p-0.5 text-xs">
              <button
                v-for="m in ['auto', 'fast', 'deep'] as const"
                :key="m"
                type="button"
                class="rounded-md px-2 py-1 capitalize transition-colors"
                :class="mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
                @click="selectMode(m)"
              >
                {{ m }}
              </button>
            </div>

            <select v-model="selectedTargetLang" class="rounded-lg border border-border bg-background px-2 py-1 text-xs" @change="runTranslate()">
              <option v-for="lang in TARGET_LANGUAGES" :key="lang.code" :value="lang.code">
                {{ lang.label }}
              </option>
            </select>

            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-muted"
              @click="runTranslate()"
            >
              <RefreshCw :size="12" />
              <span>Оновити</span>
            </button>

            <button
              type="button"
              class="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Закрити"
              @click="emit('close')"
            >
              <X :size="16" />
            </button>
          </div>
        </div>

        <div class="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border overflow-hidden md:grid-cols-2 md:divide-x md:divide-y-0">
          <div class="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-5">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Оригінал</div>
            <p class="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{{ text }}</p>
          </div>

          <div class="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Переклад і розбір</span>
              <div v-if="result?.translation" class="flex items-center gap-1.5">
                <button
                  type="button"
                  :disabled="savingVocab"
                  class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] hover:bg-muted disabled:opacity-60"
                  @click="handleSaveVocabulary"
                >
                  <Check v-if="savedVocab" :size="12" class="text-green-500" />
                  <BookmarkPlus v-else :size="12" class="text-primary" />
                  <span>{{ savedVocab ? 'Збережено' : 'У словник' }}</span>
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[11px] hover:bg-muted/80"
                  @click="handleCopy"
                >
                  <Check v-if="copied" :size="12" class="text-green-500" />
                  <Copy v-else :size="12" />
                  <span>{{ copied ? 'Скопійовано' : 'Копіювати' }}</span>
                </button>
              </div>
            </div>

            <div v-if="loading" class="flex items-center gap-2 py-6 text-xs text-muted-foreground">
              <Loader2 :size="16" class="animate-spin text-primary" />
              <span>Обробка запиту...</span>
            </div>

            <div v-else-if="error" class="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {{ error }}
            </div>

            <template v-else-if="result">
              <p class="whitespace-pre-wrap text-sm font-medium leading-relaxed text-foreground">
                {{ result.translation }}
              </p>

              <div
                v-if="result.article || result.lemma || result.plural || result.grammar_note"
                class="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3 text-xs"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span v-if="result.article" class="rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary">
                    {{ result.article }}
                  </span>
                  <span v-if="result.lemma" class="font-semibold text-foreground">{{ result.lemma }}</span>
                  <span v-if="result.plural" class="text-muted-foreground">· мн.: {{ result.plural }}</span>
                </div>
                <p v-if="result.grammar_note" class="leading-relaxed text-muted-foreground">
                  {{ result.grammar_note }}
                </p>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
