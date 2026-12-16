<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePage } from '@embedpdf/vue/runtime'

export interface ClipRegionView {
  articleIdx: number
  page: number
  rect: [number, number, number, number]
}

const props = defineProps<{
  enabled: boolean
  regions: ClipRegionView[]
}>()

const emit = defineEmits<{
  addRegion: [payload: { page: number; rect: [number, number, number, number] }]
}>()

let page: ReturnType<typeof usePage>
try {
  page = usePage()
} catch {
  page = computed(() => ({ pageIndex: 0 })) as unknown as ReturnType<typeof usePage>
}
const layerRef = ref<HTMLElement | null>(null)
const dragStart = ref<{ x: number; y: number } | null>(null)
const dragCurrent = ref<{ x: number; y: number } | null>(null)
const hoverPt = ref<{ x: number; y: number } | null>(null)

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && dragStart.value) {
    e.stopPropagation()
    dragStart.value = null
    dragCurrent.value = null
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('pointermove', onWindowPointerMove, true)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('pointermove', onWindowPointerMove, true)
})

watch(
  () => props.enabled,
  (enabled) => {
    if (!enabled) {
      hoverPt.value = null
      dragStart.value = null
      dragCurrent.value = null
    }
  },
)

const pageRegions = computed(() => props.regions.filter((r) => r.page === page.value.pageIndex))

const activeRect = computed<[number, number, number, number] | null>(() => {
  if (!dragStart.value || !dragCurrent.value) return null
  const x0 = Math.min(dragStart.value.x, dragCurrent.value.x)
  const y0 = Math.min(dragStart.value.y, dragCurrent.value.y)
  const x1 = Math.max(dragStart.value.x, dragCurrent.value.x)
  const y1 = Math.max(dragStart.value.y, dragCurrent.value.y)
  return [x0, y0, x1, y1]
})

function toNormalized(e: PointerEvent): { x: number; y: number } | null {
  const el = layerRef.value
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return null
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
  return { x, y }
}

function onPointerDown(e: PointerEvent) {
  if (!props.enabled || e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  const pt = toNormalized(e)
  if (!pt) return
  dragStart.value = pt
  dragCurrent.value = pt
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
}

function onWindowPointerMove(e: PointerEvent) {
  if (!props.enabled) return
  const el = layerRef.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  if (inside || dragStart.value) {
    const pt = toNormalized(e)
    if (pt) {
      hoverPt.value = pt
      if (dragStart.value) dragCurrent.value = pt
    }
  } else if (hoverPt.value) {
    hoverPt.value = null
  }
}

function onPointerMove(e: PointerEvent) {
  if (!props.enabled) return
  const pt = toNormalized(e)
  if (pt) hoverPt.value = pt
  if (!dragStart.value) return
  e.stopPropagation()
  if (pt) dragCurrent.value = pt
}

function onPointerLeave() {
  if (!dragStart.value) hoverPt.value = null
}

function onPointerUp(e: PointerEvent) {
  if (!dragStart.value) return
  e.stopPropagation()
  const rect = activeRect.value
  dragStart.value = null
  dragCurrent.value = null
  if (!rect) return
  const [x0, y0, x1, y1] = rect
  if (x1 - x0 < 0.015 || y1 - y0 < 0.015) return
  emit('addRegion', { page: page.value.pageIndex, rect })
}
</script>

<template>
  <div
    v-if="enabled || pageRegions.length > 0"
    ref="layerRef"
    class="absolute inset-0 z-50 size-full select-none"
    :class="enabled ? 'touch-none pointer-events-auto' : 'pointer-events-none'"
    :style="
      enabled
        ? {
            cursor: `url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M12 2v20M2 12h20' stroke='%23ffffff' stroke-width='4' stroke-linecap='round'/%3E%3Cpath d='M12 2v20M2 12h20' stroke='%23111827' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E&quot;) 12 12, crosshair`,
          }
        : undefined
    "
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerleave="onPointerLeave"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <svg
      v-if="enabled && hoverPt"
      aria-hidden="true"
      style="position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2"
    >
      <line
        :x1="`${hoverPt.x * 100}%`"
        y1="0%"
        :x2="`${hoverPt.x * 100}%`"
        y2="100%"
        stroke="rgba(255,255,255,0.75)"
        stroke-width="2.5"
        stroke-dasharray="6 4"
      />
      <line
        :x1="`${hoverPt.x * 100}%`"
        y1="0%"
        :x2="`${hoverPt.x * 100}%`"
        y2="100%"
        stroke="rgba(79,70,229,0.9)"
        stroke-width="1.25"
        stroke-dasharray="6 4"
      />
      <line
        x1="0%"
        :y1="`${hoverPt.y * 100}%`"
        x2="100%"
        :y2="`${hoverPt.y * 100}%`"
        stroke="rgba(255,255,255,0.75)"
        stroke-width="2.5"
        stroke-dasharray="6 4"
      />
      <line
        x1="0%"
        :y1="`${hoverPt.y * 100}%`"
        x2="100%"
        :y2="`${hoverPt.y * 100}%`"
        stroke="rgba(79,70,229,0.9)"
        stroke-width="1.25"
        stroke-dasharray="6 4"
      />
    </svg>
    <div
      v-for="(reg, idx) in pageRegions"
      :key="idx"
      class="pointer-events-none absolute border-2 border-indigo-500 bg-indigo-500/15"
      :style="{
        left: `${reg.rect[0] * 100}%`,
        top: `${reg.rect[1] * 100}%`,
        width: `${(reg.rect[2] - reg.rect[0]) * 100}%`,
        height: `${(reg.rect[3] - reg.rect[1]) * 100}%`,
      }"
    >
      <span class="inline-block rounded-br bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white"> #{{ reg.articleIdx + 1 }} </span>
    </div>

    <div
      v-if="activeRect"
      class="pointer-events-none absolute border-2 border-dashed border-emerald-400 bg-emerald-400/15"
      :style="{
        left: `${activeRect[0] * 100}%`,
        top: `${activeRect[1] * 100}%`,
        width: `${(activeRect[2] - activeRect[0]) * 100}%`,
        height: `${(activeRect[3] - activeRect[1]) * 100}%`,
      }"
    />
  </div>
</template>
