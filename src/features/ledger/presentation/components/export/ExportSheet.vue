<script setup lang="ts">
import { computed, onUnmounted, ref, useId } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconDocument from '@/core/designsystem/icons/IconDocument.vue'
import IconTable from '@/core/designsystem/icons/IconTable.vue'
import OraRadioButton from '@/core/designsystem/radio-button/OraRadioButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { connection } from '@/core/network/connection'
import { downloadFile } from '@/core/platform/files'
import { REPORT_ICONS, type ExportChoice } from '../../export/exportChoices'
import { reportCsv } from '../../export/reportCsv'
import { reportFile, type ExportSource, type ExportTarget } from '../../export/reportFile'
import { loadReportPdf, losesLetters, type ReportPdfWriter } from '../../export/reportPdf'
import ExportCover from './ExportCover.vue'
import ExportDone from './ExportDone.vue'

type FileType = 'pdf' | 'csv'

const { report, title, source, choices, initial } = defineProps<{
  /** The report on screen, and the file unless there are `choices`. */
  report: ExportTarget['report']
  title: string
  source: ExportSource
  /** The parts of it to choose from. */
  choices?: ExportChoice[]
  /** The id of the choice made already; the first by default. */
  initial?: string
  returnFocus?: HTMLElement | null
}>()

const emit = defineEmits<{ close: [] }>()

const id = useId()
// As it opened: with a narrower window the page no longer has the account that was chosen here.
const offered = choices
const choice = ref(initial ?? offered?.[0]?.id ?? '')
const target = computed<ExportTarget>(
  () => offered?.find((item) => item.id === choice.value)?.target ?? ({ report } as ExportTarget),
)
const file = computed(() => reportFile(target.value, source))

// Loaded ahead, to know whether it can be had; exporting tries again and reports a failure.
const writer = ref<ReportPdfWriter | null>(null)
loadReportPdf().then(
  (loaded) => (writer.value = loaded),
  () => {},
)
/** The PDF library is not kept on the device, unlike the rest of the app. */
const pdfOffline = computed(() => !writer.value && connection.value !== 'online')

const picked = ref<FileType>('pdf')
const type = computed({
  get: () => (pdfOffline.value ? 'csv' : picked.value),
  set: (chosen: FileType) => (picked.value = chosen),
})
const types = computed(() => [
  {
    value: 'pdf' as const,
    label: 'PDF',
    description: pdfOffline.value
      ? 'Connect to the internet to make a PDF'
      : losesLetters(file.value)
        ? 'Leaves out emoji and some letters in names. A CSV keeps them.'
        : 'Ready to read, print or share',
    icon: IconDocument,
    disabled: pdfOffline.value,
  },
  {
    value: 'csv' as const,
    label: 'CSV',
    description: 'For Excel or Google Sheets',
    icon: IconTable,
    disabled: false,
  },
])

const facts = computed(() => [
  { label: 'Book', text: file.value.book },
  { label: 'Period', text: file.value.period },
  ...(file.value.summary ? [{ label: 'Note', text: file.value.summary }] : []),
])

const busy = ref(false)
const failed = ref(false)
const saved = ref<{ title: string; type: FileType; fileName: string } | null>(null)
let closed = false

function close() {
  closed = true
  emit('close')
}
onUnmounted(() => (closed = true))

async function save() {
  if (busy.value) return
  busy.value = true
  failed.value = false
  const made = file.value
  const as = type.value
  try {
    const write = as === 'pdf' ? await loadReportPdf() : null
    if (write) writer.value = write
    // A long ledger takes a moment, in which the page cannot say that it is busy.
    await new Promise((resolve) => setTimeout(resolve, 30))
    if (closed) return
    const blob = write ? write(made, new Date()) : reportCsv(made)
    const fileName = `${made.name}.${as}`
    downloadFile(blob, fileName)
    saved.value = { title: made.title, type: as, fileName }
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<!--
  Makes a file of a report on the device (`Side Sheet/Export Report`, `Bottom Sheet/Export Report`).
  Nothing is uploaded; the browser saves it.
-->
<template>
  <OraModalSheet title="Export" :overline="title" :return-focus="returnFocus" @close="close">
    <ExportDone
      v-if="saved"
      :icon="REPORT_ICONS[report]"
      :title="saved.title"
      :type="saved.type"
      :file-name="saved.fileName"
    />
    <form
      v-else
      :id="`${id}-form`"
      class="flex flex-col gap-6 px-7 pt-2 pb-6 max-sm:gap-5"
      @submit.prevent="save"
    >
      <ExportCover :icon="REPORT_ICONS[report]" :short="!!offered" :calm="failed" />

      <dl class="flex flex-col gap-2 text-body-medium">
        <div v-for="fact in facts" :key="fact.label" class="flex gap-4">
          <dt class="w-18 flex-none text-on-surface-variant">{{ fact.label }}</dt>
          <dd class="min-w-0 font-medium wrap-break-word">{{ fact.text }}</dd>
        </div>
      </dl>

      <div v-if="offered" role="radiogroup" :aria-labelledby="`${id}-what`">
        <h3 :id="`${id}-what`" class="mb-2 text-title-small font-semibold">What to export</h3>
        <div class="flex flex-col gap-0.75">
          <label
            v-for="item in offered"
            :key="item.id"
            class="group flex items-center gap-3.5 rounded-list-inner bg-surface-container py-3.5 pr-1.5 pl-4 first:rounded-t-list-outer last:rounded-b-list-outer"
            :class="busy ? 'opacity-38' : 'cursor-pointer'"
          >
            <span
              class="flex size-11 flex-none items-center justify-center rounded-full bg-primary-container text-on-primary-container"
            >
              <component :is="item.icon" />
            </span>
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="truncate text-body-large font-medium">{{ item.label }}</span>
              <span class="text-body-medium text-on-surface-variant">{{ item.description }}</span>
            </span>
            <OraRadioButton
              v-model="choice"
              :value="item.id"
              :name="`${id}-what`"
              :disabled="busy"
            />
          </label>
        </div>
      </div>

      <div role="radiogroup" :aria-labelledby="`${id}-type`">
        <h3 :id="`${id}-type`" class="mb-2 text-title-small font-semibold">File type</h3>
        <div class="grid grid-cols-2 gap-2">
          <label
            v-for="item in types"
            :key="item.value"
            class="flex min-h-38 flex-col gap-3 rounded-[24px] p-4"
            :class="[
              type === item.value
                ? 'bg-primary-container text-on-primary-container inset-ring-2 inset-ring-primary'
                : 'bg-surface-container',
              busy || item.disabled ? 'opacity-38' : 'cursor-pointer',
            ]"
          >
            <span class="flex items-start justify-between">
              <span
                class="flex size-11 items-center justify-center rounded-2xl"
                :class="
                  type === item.value
                    ? 'bg-surface-container-lowest'
                    : 'bg-secondary-container text-on-secondary-container'
                "
              >
                <component :is="item.icon" />
              </span>
              <OraRadioButton
                v-model="type"
                :value="item.value"
                :name="`${id}-type`"
                :disabled="busy || item.disabled"
                class="-m-2.5"
              />
            </span>
            <span class="flex flex-col gap-0.5">
              <span class="text-title-medium font-semibold">{{ item.label }}</span>
              <span
                class="text-body-small"
                :class="type !== item.value && 'text-on-surface-variant'"
              >
                {{ item.description }}
              </span>
            </span>
          </label>
        </div>
      </div>

      <p class="text-body-medium text-on-surface-variant">
        The file is made on this device and isn't encrypted. Anyone who can open it can read your
        numbers.
      </p>
      <p v-if="failed" role="alert" class="text-body-medium font-medium text-error">
        We couldn't make the file. Try again.
      </p>
    </form>

    <template #footer>
      <footer class="grid grid-cols-2 gap-3 bg-surface-container px-6 pt-4 pb-6">
        <template v-if="saved">
          <OraButton key="another" variant="outlined" size="m" @click="saved = null">
            Export another
          </OraButton>
          <OraButton key="done" size="m" @click="close">Done</OraButton>
        </template>
        <template v-else>
          <OraButton key="cancel" variant="outlined" size="m" @click="close"> Cancel </OraButton>
          <OraButton key="export" type="submit" :form="`${id}-form`" size="m" :disabled="busy">
            {{ busy ? 'Exporting…' : failed ? 'Try again' : 'Export' }}
          </OraButton>
        </template>
      </footer>
    </template>
  </OraModalSheet>
</template>
