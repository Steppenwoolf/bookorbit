<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BookOpenCheck, CheckCircle2, Eye, Layers, Loader2, Search, Trash2 } from '@lucide/vue'
import { deleteVocabularyEntry, listVocabularyEntries, reviewVocabularyEntry } from '../api/languageApi'
import type { SrsGrade, VocabularyEntry } from '../types'

type TabMode = 'srs' | 'list'

const activeTab = ref<TabMode>('srs')
const loading = ref(false)
const error = ref<string | null>(null)
const items = ref<VocabularyEntry[]>([])
const total = ref(0)
const dueCount = ref(0)

const searchQuery = ref('')
const dueOnly = ref(false)

const dueQueue = ref<VocabularyEntry[]>([])
const revealed = ref(false)
const grading = ref(false)

const currentCard = computed(() => dueQueue.value[0] ?? null)

async function loadList() {
  loading.value = true
  error.value = null
  try {
    const res = await listVocabularyEntries({
      dueOnly: dueOnly.value,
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

async function loadDueQueue() {
  loading.value = true
  error.value = null
  revealed.value = false
  try {
    const res = await listVocabularyEntries({ dueOnly: true, limit: 100 })
    dueQueue.value = res.items
    dueCount.value = res.dueCount
    total.value = Math.max(total.value, res.total)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Помилка завантаження карток'
  } finally {
    loading.value = false
  }
}

async function handleGrade(grade: SrsGrade) {
  const card = currentCard.value
  if (!card || grading.value) return
  grading.value = true
  try {
    await reviewVocabularyEntry(card.id, grade)
    dueQueue.value = dueQueue.value.slice(1)
    dueCount.value = Math.max(0, dueCount.value - (grade === 'again' ? 0 : 1))
    if (grade === 'again') {
      dueQueue.value.push(card)
    }
    revealed.value = false
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не вдалося зберегти оцінку'
  } finally {
    grading.value = false
  }
}

async function handleDelete(id: number) {
  try {
    await deleteVocabularyEntry(id)
    items.value = items.value.filter((item) => item.id !== id)
    dueQueue.value = dueQueue.value.filter((item) => item.id !== id)
    total.value = Math.max(0, total.value - 1)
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

watch([dueOnly], () => {
  if (activeTab.value === 'list') {
    void loadList()
  }
})

onMounted(async () => {
  await loadDueQueue()
  if (dueQueue.value.length === 0) {
    activeTab.value = 'list'
    await loadList()
  }
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold text-foreground">Словник та тренування</h1>
        <p class="mt-0.5 text-xs text-muted-foreground">
          До повторення зараз: <span class="font-semibold text-primary">{{ dueCount }}</span>
        </p>
      </div>

      <div class="inline-flex rounded-xl border border-border bg-card p-1 text-xs">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors"
          :class="activeTab === 'srs' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
          @click="activeTab = 'srs'"
        >
          <Layers :size="14" />
          <span>Тренування ({{ dueCount }})</span>
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors"
          :class="activeTab === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'"
          @click="activeTab = 'list'"
        >
          <BookOpenCheck :size="14" />
          <span>Список слів</span>
        </button>
      </div>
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
        <p class="max-w-md text-xs text-muted-foreground">
          Виділяйте нові слова або фрази під час читання та натискайте «У словник», щоб поповнити картки.
        </p>
      </div>

      <div v-else class="mx-auto flex w-full max-w-2xl flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div class="flex items-center justify-between text-xs text-muted-foreground">
          <span>Карток у черзі: {{ dueQueue.length }}</span>
          <span class="uppercase">{{ currentCard.sourceLang }} → {{ currentCard.targetLang }}</span>
        </div>

        <div class="space-y-3 py-4 text-center">
          <div class="text-2xl font-semibold text-foreground">{{ currentCard.word }}</div>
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
                @click="handleDelete(entry.id)"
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
  </div>
</template>
