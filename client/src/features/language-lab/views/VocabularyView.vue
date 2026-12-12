<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BookOpenCheck, CheckCircle2, Eye, FolderPlus, Layers, Loader2, Search, Trash2, Upload, X } from '@lucide/vue'
import {
  createVocabularyDeck,
  deleteVocabularyDeck,
  deleteVocabularyEntry,
  enrichVocabularyEntry,
  getStudyQueue,
  importVocabularyDeck,
  listVocabularyDecks,
  listVocabularyEntries,
  reviewVocabularyEntry,
  undoVocabularyReview,
  type StudyQueueCounts,
  type VocabularySettings,
} from '../api/languageApi'
import type { DeckKind, SrsGrade, VocabularyDeck, VocabularyEntry } from '../types'

type TabMode = 'srs' | 'list'

const activeTab = ref<TabMode>('srs')
const loading = ref(false)
const error = ref<string | null>(null)

const languages = ref<string[]>(['de'])
const selectedLang = ref<string>('de')
const decks = ref<VocabularyDeck[]>([])
const selectedDeckId = ref<number | 'all'>('all')

const items = ref<VocabularyEntry[]>([])
const total = ref(0)
const dueCount = ref(0)

const searchQuery = ref('')
const dueOnly = ref(false)

const dueQueue = ref<VocabularyEntry[]>([])
const studyCounts = ref<StudyQueueCounts | null>(null)
const studySettings = ref<VocabularySettings | null>(null)
const intervalPreviews = ref<Record<SrsGrade, string> | null>(null)
const extraNew = ref(0)
const undoStack = ref<Array<{ logId: number; entryId: number }>>([])
const undoing = ref(false)
const enriching = ref(false)
const cardShownAt = ref(Date.now())
const revealed = ref(false)
const grading = ref(false)

// Create deck modal
const showCreateModal = ref(false)
const newDeckName = ref('')
const newDeckKind = ref<DeckKind>('thematic')
const newDeckLang = ref('de')
const creatingDeck = ref(false)

// Import modal
const showImportModal = ref(false)
const importText = ref('')
const importing = ref(false)
const importResult = ref<string | null>(null)

const thematicDecks = computed(() => decks.value.filter((d) => d.kind === 'thematic'))
const customDecks = computed(() => decks.value.filter((d) => d.kind === 'custom'))
const activeDeck = computed(() => (selectedDeckId.value === 'all' ? null : (decks.value.find((d) => d.id === selectedDeckId.value) ?? null)))
const currentCard = computed(() => dueQueue.value[0] ?? null)

async function loadDecks() {
  try {
    const res = await listVocabularyDecks(selectedLang.value === 'all' ? undefined : selectedLang.value)
    decks.value = res.decks
    if (res.languages.length > 0) {
      languages.value = res.languages
    }
    if (selectedDeckId.value !== 'all' && !res.decks.some((d) => d.id === selectedDeckId.value)) {
      selectedDeckId.value = 'all'
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка завантаження словників'
  }
}

async function loadList() {
  loading.value = true
  error.value = null
  try {
    const res = await listVocabularyEntries({
      dueOnly: dueOnly.value,
      deckId: selectedDeckId.value === 'all' ? undefined : selectedDeckId.value,
      sourceLang: selectedLang.value === 'all' ? undefined : selectedLang.value,
      search: searchQuery.value.trim() || undefined,
      limit: 200,
    })
    items.value = res.items
    total.value = res.total
    dueCount.value = res.dueCount
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка завантаження словника'
  } finally {
    loading.value = false
  }
}

async function loadDueQueue(silent = false) {
  if (!silent) loading.value = true
  error.value = null
  revealed.value = false
  try {
    const res = await getStudyQueue({
      deckId: selectedDeckId.value === 'all' ? undefined : selectedDeckId.value,
      sourceLang: selectedLang.value === 'all' ? undefined : selectedLang.value,
      limit: 50,
      extraNew: extraNew.value,
    })
    dueQueue.value = res.items
    studyCounts.value = res.counts
    studySettings.value = res.settings
    intervalPreviews.value = res.intervalPreviews
    dueCount.value = res.counts.learning + res.counts.review + res.counts.newRemaining
    cardShownAt.value = Date.now()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка завантаження карток'
  } finally {
    loading.value = false
  }
}

async function reloadCurrentView() {
  await loadDecks()
  if (activeTab.value === 'srs') {
    await loadDueQueue()
  } else {
    await loadList()
  }
}

function openCreateModal() {
  newDeckLang.value = selectedLang.value === 'all' ? 'de' : selectedLang.value
  showCreateModal.value = true
}

function openImportModal() {
  importResult.value = null
  showImportModal.value = true
}

async function handleCreateDeck() {
  if (!newDeckName.value.trim() || creatingDeck.value) return
  creatingDeck.value = true
  error.value = null
  try {
    const created = await createVocabularyDeck({
      name: newDeckName.value.trim(),
      kind: newDeckKind.value,
      sourceLang: newDeckLang.value.trim() || 'de',
    })
    showCreateModal.value = false
    newDeckName.value = ''
    selectedLang.value = created.sourceLang
    await loadDecks()
    selectedDeckId.value = created.id
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося створити словник'
  } finally {
    creatingDeck.value = false
  }
}

async function handleDeleteDeck(deck: VocabularyDeck) {
  if (deck.isDefault) return
  try {
    await deleteVocabularyDeck(deck.id)
    if (selectedDeckId.value === deck.id) {
      selectedDeckId.value = 'all'
    }
    await reloadCurrentView()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося видалити словник'
  }
}

async function handleImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  importText.value = await file.text()
  input.value = ''
}

async function handleImportSubmit() {
  if (!activeDeck.value || !importText.value.trim() || importing.value) return
  importing.value = true
  importResult.value = null
  error.value = null
  try {
    const res = await importVocabularyDeck(activeDeck.value.id, importText.value)
    importResult.value = `Імпортовано записів: ${res.imported}`
    importText.value = ''
    await reloadCurrentView()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка імпорту'
  } finally {
    importing.value = false
  }
}

async function handleGrade(grade: SrsGrade) {
  const card = currentCard.value
  if (!card || grading.value || undoing.value) return
  grading.value = true
  error.value = null
  const clientReviewId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : undefined
  const durationMs = Math.min(3_600_000, Math.max(0, Date.now() - cardShownAt.value))
  const scope = {
    deckId: selectedDeckId.value === 'all' ? undefined : selectedDeckId.value,
    sourceLang: selectedLang.value === 'all' ? undefined : selectedLang.value,
    extraNew: extraNew.value,
  }
  try {
    const res = await reviewVocabularyEntry(card.id, {
      grade,
      clientReviewId,
      expectedVersion: (card as VocabularyEntry & { version?: number }).version,
      durationMs,
      ...scope,
    })
    const rest = dueQueue.value.slice(1).filter((c) => c.id !== card.id)
    const learnAheadMs = (studySettings.value?.learnAheadMinutes ?? 20) * 60_000
    const entryState = (res.entry as VocabularyEntry & { state?: string }).state
    const isShortStep = entryState === 'learning' || entryState === 'relearning'
    const nextMs = res.entry.nextReviewAt ? new Date(res.entry.nextReviewAt).getTime() : Infinity
    if (isShortStep && nextMs <= Date.now() + learnAheadMs) {
      const insertAt = grade === 'again' ? Math.min(2, rest.length) : Math.min(6, rest.length)
      rest.splice(insertAt, 0, res.entry)
    }
    dueQueue.value = rest
    studyCounts.value = res.counts
    intervalPreviews.value = res.intervalPreviews
    dueCount.value = res.counts.learning + res.counts.review + res.counts.newRemaining
    if (!res.idempotentReplay && res.reviewLogId) {
      undoStack.value.push({ logId: res.reviewLogId, entryId: card.id })
      if (undoStack.value.length > 20) undoStack.value.shift()
    }
    revealed.value = false
    cardShownAt.value = Date.now()
    if (dueQueue.value.length === 0 && dueCount.value > 0) {
      await loadDueQueue(true)
    }
    void loadDecks()
  } catch (err) {
    if ((err as Error & { status?: number })?.status === 409) {
      await loadDueQueue(true)
      return
    }
    error.value = err instanceof Error ? err.message : 'Не вдалося зберегти оцінку'
  } finally {
    grading.value = false
  }
}

async function handleUndo() {
  const last = undoStack.value[undoStack.value.length - 1]
  if (!last || undoing.value || grading.value) return
  undoing.value = true
  error.value = null
  try {
    const res = await undoVocabularyReview(last.logId, {
      deckId: selectedDeckId.value === 'all' ? undefined : selectedDeckId.value,
      sourceLang: selectedLang.value === 'all' ? undefined : selectedLang.value,
      extraNew: extraNew.value,
    })
    undoStack.value.pop()
    dueQueue.value = [res.entry, ...dueQueue.value.filter((c) => c.id !== res.entry.id)]
    studyCounts.value = res.counts
    intervalPreviews.value = res.intervalPreviews
    dueCount.value = res.counts.learning + res.counts.review + res.counts.newRemaining
    revealed.value = false
    cardShownAt.value = Date.now()
  } catch (err) {
    undoStack.value.pop()
    await loadDueQueue(true)
    error.value = err instanceof Error ? err.message : 'Не вдалося скасувати оцінку'
  } finally {
    undoing.value = false
  }
}

async function handleLoadExtraNew() {
  extraNew.value += 10
  await loadDueQueue()
}

async function handleEnrichCard() {
  const card = currentCard.value
  if (!card || enriching.value) return
  enriching.value = true
  error.value = null
  try {
    const updated = await enrichVocabularyEntry(card.id)
    dueQueue.value = dueQueue.value.map((c) => (c.id === updated.id ? updated : c))
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося розібрати слово'
  } finally {
    enriching.value = false
  }
}

async function handleDeleteEntry(id: number) {
  try {
    await deleteVocabularyEntry(id)
    items.value = items.value.filter((item) => item.id !== id)
    dueQueue.value = dueQueue.value.filter((item) => item.id !== id)
    total.value = Math.max(0, total.value - 1)
    void loadDecks()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося видалити запис'
  }
}

function formatDueDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  if (date.getTime() <= Date.now()) return 'Зараз'
  return date.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' })
}

watch(activeTab, (tab) => {
  if (tab === 'srs') {
    void loadDueQueue()
  } else {
    void loadList()
  }
})

watch(selectedLang, () => {
  selectedDeckId.value = 'all'
  void reloadCurrentView()
})

watch(selectedDeckId, () => {
  if (activeTab.value === 'srs') {
    void loadDueQueue()
  } else {
    void loadList()
  }
})

watch(dueOnly, () => {
  if (activeTab.value === 'list') {
    void loadList()
  }
})

onMounted(async () => {
  await loadDecks()
  await loadDueQueue()
  if (dueQueue.value.length === 0) {
    activeTab.value = 'list'
    await loadList()
  }
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
    <!-- Top Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold text-foreground">Словники та тренування</h1>
        <p class="mt-0.5 text-xs text-muted-foreground">
          До повторення зараз: <span class="font-semibold text-primary">{{ dueQueue.length }}</span>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- Language Filter -->
        <select
          v-model="selectedLang"
          class="rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground uppercase"
          title="Мова вивчення"
        >
          <option value="all">Усі мови</option>
          <option v-for="lang in languages" :key="lang" :value="lang">{{ lang }}</option>
        </select>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
          @click="openCreateModal"
        >
          <FolderPlus :size="14" class="text-primary" />
          <span>Новий словник</span>
        </button>

        <button
          v-if="activeDeck"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
          @click="openImportModal"
        >
          <Upload :size="14" class="text-primary" />
          <span>Імпорт</span>
        </button>

        <div class="inline-flex rounded-xl border border-border bg-card p-1 text-xs">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition-colors"
            :class="activeTab === 'srs' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="activeTab = 'srs'"
          >
            <Layers :size="14" />
            <span>Тренування</span>
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition-colors"
            :class="activeTab === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
            @click="activeTab = 'list'"
          >
            <BookOpenCheck :size="14" />
            <span>Список</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Deck Selector Bar: General -> Thematic -> Custom -->
    <div class="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/60 p-3 text-xs">
      <button
        type="button"
        class="rounded-lg px-3 py-1.5 font-medium transition-colors"
        :class="selectedDeckId === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-foreground hover:bg-muted'"
        @click="selectedDeckId = 'all'"
      >
        Загальний словник
      </button>

      <template v-if="thematicDecks.length > 0">
        <span class="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Тематичні:</span>
        <div
          v-for="deck in thematicDecks"
          :key="deck.id"
          class="inline-flex items-center gap-1 rounded-lg border border-border/70 px-2.5 py-1 transition-colors"
          :class="selectedDeckId === deck.id ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'"
        >
          <button type="button" class="font-medium" @click="selectedDeckId = deck.id">
            {{ deck.name }} ({{ deck.dueCount }}/{{ deck.totalCount }})
          </button>
          <button
            v-if="!deck.isDefault"
            type="button"
            class="opacity-70 hover:opacity-100"
            title="Видалити словник"
            @click.stop="handleDeleteDeck(deck)"
          >
            <X :size="12" />
          </button>
        </div>
      </template>

      <template v-if="customDecks.length > 0">
        <span class="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Користувацькі:</span>
        <div
          v-for="deck in customDecks"
          :key="deck.id"
          class="inline-flex items-center gap-1 rounded-lg border border-border/70 px-2.5 py-1 transition-colors"
          :class="selectedDeckId === deck.id ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'"
        >
          <button type="button" class="font-medium" @click="selectedDeckId = deck.id">
            {{ deck.name }} ({{ deck.dueCount }}/{{ deck.totalCount }})
          </button>
          <button
            v-if="!deck.isDefault"
            type="button"
            class="opacity-70 hover:opacity-100"
            title="Видалити словник"
            @click.stop="handleDeleteDeck(deck)"
          >
            <X :size="12" />
          </button>
        </div>
      </template>
    </div>

    <div v-if="error" class="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
      {{ error }}
    </div>

    <div v-if="loading" class="flex items-center gap-2 py-10 text-sm text-muted-foreground">
      <Loader2 :size="18" class="animate-spin text-primary" />
      <span>Завантаження...</span>
    </div>

    <!-- SRS Flashcards Tab -->
    <template v-else-if="activeTab === 'srs'">
      <div
        v-if="!currentCard"
        class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-14 text-center"
      >
        <CheckCircle2 :size="36" class="text-green-500" />
        <div class="text-base font-semibold text-foreground">На сьогодні все повторено</div>
        <p class="max-w-md text-xs text-muted-foreground">Виділяйте слова під час читання або імпортуйте тематичний словник через кнопку «Імпорт».</p>
        <button
          type="button"
          class="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:opacity-90"
          @click="handleLoadExtraNew"
        >
          +10 нових слів
        </button>
      </div>

      <div v-else class="mx-auto flex w-full max-w-2xl flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div class="flex items-center justify-between text-xs text-muted-foreground">
          <span>Карток у черзі: {{ dueQueue.length }}</span>
          <div class="flex items-center gap-3">
            <button
              v-if="undoStack.length > 0"
              type="button"
              :disabled="undoing"
              class="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium hover:bg-muted disabled:opacity-60"
              @click="handleUndo"
            >
              ↶ Скасувати
            </button>
            <span class="uppercase">{{ currentCard.sourceLang }} → {{ currentCard.targetLang }}</span>
          </div>
        </div>

        <div class="space-y-3 py-4 text-center">
          <div class="flex flex-wrap items-center justify-center gap-2 text-2xl font-semibold text-foreground">
            <span v-if="currentCard.article" class="rounded-lg bg-primary/15 px-2.5 py-0.5 text-lg font-semibold text-primary">
              {{ currentCard.article }}
            </span>
            <span>{{ currentCard.word }}</span>
          </div>
          <p v-if="currentCard.context" class="mx-auto max-w-xl rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {{ currentCard.context }}
          </p>
        </div>

        <div v-if="!revealed" class="flex justify-center pt-2">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90"
            @click="revealed = true"
          >
            <Eye :size="16" />
            <span>Показати переклад</span>
          </button>
        </div>

        <template v-else>
          <div class="space-y-3 border-t border-border pt-4">
            <div class="text-center text-lg font-medium text-foreground">{{ currentCard.translation }}</div>

            <div
              v-if="currentCard.article || currentCard.lemma || currentCard.plural || currentCard.grammarNote"
              class="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3 text-xs"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span v-if="currentCard.article" class="rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary">
                  {{ currentCard.article }}
                </span>
                <span v-if="currentCard.lemma" class="font-semibold text-foreground">{{ currentCard.lemma }}</span>
                <span v-if="currentCard.plural" class="text-muted-foreground">· мн.: {{ currentCard.plural }}</span>
              </div>
              <p v-if="currentCard.grammarNote" class="leading-relaxed text-muted-foreground">
                {{ currentCard.grammarNote }}
              </p>
              <p v-if="(currentCard as VocabularyEntry & { explanation?: string | null }).explanation" class="leading-relaxed text-foreground/90">
                <span class="font-semibold text-primary">Розбір слова: </span>
                {{ (currentCard as VocabularyEntry & { explanation?: string | null }).explanation }}
              </p>
            </div>

            <div v-if="!(currentCard as VocabularyEntry & { explanation?: string | null }).explanation" class="flex justify-center">
              <button
                type="button"
                :disabled="enriching"
                class="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted disabled:opacity-60"
                @click="handleEnrichCard"
              >
                {{ enriching ? 'Аналіз...' : 'Розібрати слово' }}
              </button>
            </div>

            <div class="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4">
              <button
                type="button"
                :disabled="grading"
                class="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-60"
                @click="handleGrade('again')"
              >
                Знову (10 хв)
              </button>
              <button
                type="button"
                :disabled="grading"
                class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-400 disabled:opacity-60"
                @click="handleGrade('hard')"
              >
                Важко
              </button>
              <button
                type="button"
                :disabled="grading"
                class="rounded-xl bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
                @click="handleGrade('good')"
              >
                Добре
              </button>
              <button
                type="button"
                :disabled="grading"
                class="rounded-xl border border-green-500/40 bg-green-500/10 px-3 py-2 text-xs font-medium text-green-600 hover:bg-green-500/20 dark:text-green-400 disabled:opacity-60"
                @click="handleGrade('easy')"
              >
                Легко
              </button>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- List Tab -->
    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="relative flex-1 min-w-[220px]">
          <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Пошук слова, леми або перекладу..."
            class="w-full rounded-xl border border-border bg-card py-2 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            @keydown.enter="loadList"
          />
        </div>

        <label class="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input v-model="dueOnly" type="checkbox" class="rounded border-border" />
          <span>Лише до повторення</span>
        </label>
      </div>

      <div v-if="items.length === 0" class="rounded-2xl border border-border bg-card px-6 py-10 text-center text-xs text-muted-foreground">
        Словник поки порожній.
      </div>

      <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div v-for="entry in items" :key="entry.id" class="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card p-4">
          <div class="space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span v-if="entry.article" class="rounded bg-primary/15 px-1.5 py-0.5 text-xs font-semibold text-primary">
                  {{ entry.article }}
                </span>
                <span class="text-sm font-semibold text-foreground">{{ entry.word }}</span>
                <span v-if="entry.lemma && entry.lemma !== entry.word" class="text-xs text-muted-foreground"> ({{ entry.lemma }}) </span>
                <span v-if="entry.plural" class="text-xs text-muted-foreground">· мн.: {{ entry.plural }}</span>
              </div>
              <button
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                title="Видалити"
                @click="handleDeleteEntry(entry.id)"
              >
                <Trash2 :size="14" />
              </button>
            </div>

            <p class="text-sm text-foreground">{{ entry.translation }}</p>
            <p v-if="entry.grammarNote" class="text-xs leading-relaxed text-muted-foreground">{{ entry.grammarNote }}</p>
            <p v-if="entry.context" class="rounded bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground">
              {{ entry.context }}
            </p>
          </div>

          <div class="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Повторень: {{ entry.repetitions }} · інтервал: {{ entry.intervalDays }} дн.</span>
            <span>Наступне: {{ formatDueDate(entry.nextReviewAt) }}</span>
          </div>
        </div>
      </div>
    </template>

    <!-- Create Deck Modal -->
    <div v-if="showCreateModal" class="fixed inset-0 z-[70] flex items-center justify-center bg-scrim/60 p-4" @click="showCreateModal = false">
      <div class="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl" @click.stop>
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold">Новий словник</h3>
          <button type="button" class="text-muted-foreground hover:text-foreground" @click="showCreateModal = false">
            <X :size="16" />
          </button>
        </div>

        <div class="space-y-3 text-xs">
          <div>
            <label class="mb-1 block text-muted-foreground">Назва</label>
            <input
              v-model="newDeckName"
              type="text"
              placeholder="Наприклад: B2 Wortschatz або IT Німецька"
              class="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground"
            />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="mb-1 block text-muted-foreground">Тип</label>
              <select v-model="newDeckKind" class="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-foreground">
                <option value="thematic">Тематичний</option>
                <option value="custom">Користувацький</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-muted-foreground">Мова (ISO)</label>
              <input
                v-model="newDeckLang"
                type="text"
                placeholder="de"
                class="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
            </div>
          </div>
        </div>

        <div class="flex justify-end gap-2">
          <button type="button" class="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted" @click="showCreateModal = false">
            Скасувати
          </button>
          <button
            type="button"
            :disabled="creatingDeck || !newDeckName.trim()"
            class="rounded-lg bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
            @click="handleCreateDeck"
          >
            Створити
          </button>
        </div>
      </div>
    </div>

    <!-- Import Modal -->
    <div
      v-if="showImportModal && activeDeck"
      class="fixed inset-0 z-[70] flex items-center justify-center bg-scrim/60 p-4"
      @click="showImportModal = false"
    >
      <div class="w-full max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl" @click.stop>
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold">Імпорт у словник «{{ activeDeck.name }}»</h3>
          <button type="button" class="text-muted-foreground hover:text-foreground" @click="showImportModal = false">
            <X :size="16" />
          </button>
        </div>

        <p class="text-[11px] leading-relaxed text-muted-foreground">
          Формат CSV/TSV (розділювач `;`, `,` або Tab): <code>слово;переклад;артикль;лема;множина;примітка;контекст</code> або JSON-масив.
        </p>

        <input type="file" accept=".csv,.tsv,.txt,.json" class="block w-full text-xs text-muted-foreground" @change="handleImportFile" />

        <textarea
          v-model="importText"
          rows="7"
          placeholder="Haus;будинок;das;Haus;Häuser&#10;entscheiden;вирішувати"
          class="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground"
        />

        <div v-if="importResult" class="rounded-lg bg-green-500/10 px-3 py-2 text-xs text-green-600 dark:text-green-400">
          {{ importResult }}
        </div>

        <div class="flex justify-end gap-2">
          <button type="button" class="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted" @click="showImportModal = false">
            Закрити
          </button>
          <button
            type="button"
            :disabled="importing || !importText.trim()"
            class="rounded-lg bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
            @click="handleImportSubmit"
          >
            {{ importing ? 'Імпортую...' : 'Імпортувати' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
