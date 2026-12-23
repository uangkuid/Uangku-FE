<script setup lang="ts">
import { computed, ref } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraLinearProgress from '@/core/designsystem/linear-progress/OraLinearProgress.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const props = defineProps<{
  /** Who was just removed: the rotation is what keeps them out of new data. */
  removed?: string
}>()

const emit = defineEmits<{ close: [] }>()

const family = useFamilyStore()
const done = ref(false)
const failure = ref<unknown>(null)
/** Asked once more before another run is cancelled. */
const cancelling = ref(false)

const reason = computed(() =>
  failure.value instanceof FamilyKeyError ? failure.value.failure : null,
)
/** Family changes stay locked until that run expires, or the user cancels it here. */
const blocked = computed(() =>
  ['rotationInProgress', 'unverifiedRecord'].includes(reason.value?.reason ?? ''),
)
const message = computed(() => {
  if (!failure.value) return ''
  const why = reason.value
  const writerId =
    why?.reason === 'untrustedMember'
      ? why.userId
      : why?.reason === 'unverifiedRecord'
        ? why.record.writerId
        : null
  const copy = familyErrorCopy(failure.value, 'rotate the family key')
  const member = family.members.find((item) => item.userId === writerId)
  return member ? `${copy} (${sealedNameText(member.name, 'Family member')})` : copy
})
const percent = computed(() => {
  const now = family.progress
  return now?.total ? (now.done / now.total) * 100 : undefined
})

async function rotate() {
  failure.value = null
  cancelling.value = false
  try {
    await family.rotate()
    done.value = true
    // The new Secret Key's kit opens once no sheet is in the way.
    if (family.secretWaiting) emit('close')
  } catch (error) {
    failure.value = error
  }
}

async function cancelRotation() {
  if (!cancelling.value) {
    cancelling.value = true
    return
  }
  try {
    await family.abortRotation()
    failure.value = null
  } catch (error) {
    failure.value = error
  }
  cancelling.value = false
}
</script>

<!-- Rotates the family key (no design yet, a plain sheet). -->
<template>
  <OraModalSheet title="Rotate family key" overline="Family" @close="emit('close')">
    <div class="flex flex-col gap-4 px-7 pt-2 pb-6">
      <p v-if="props.removed" role="status" class="text-body-large">
        {{ props.removed }} was removed. Rotate the key now so that they can't read what the family
        writes from here on.
      </p>
      <p class="text-body-medium text-on-surface-variant">
        A new family key is made on this device and the family's data is sealed to it again. Family
        changes are locked while it runs. Keep this tab open. If someone who knows the Family Secret
        Key left, you also get a new one to save.
      </p>
      <p v-if="done" role="status" class="text-body-large">The family key was rotated.</p>
      <div v-else-if="family.rotating" role="status" class="flex flex-col gap-2">
        <span class="text-body-medium">Rotating…</span>
        <OraLinearProgress :value="percent" label="Rotation progress" />
      </div>
      <p v-if="message" role="alert" class="text-body-medium text-error">{{ message }}</p>
      <p v-if="blocked && cancelling" class="text-body-medium text-on-surface-variant">
        This cancels whichever rotation is running when you confirm, even one started since the
        message above.
      </p>
      <OraButton v-if="blocked" variant="outlined" class="self-start" @click="cancelRotation">
        {{ cancelling ? 'Yes, cancel the running rotation' : 'Cancel the running rotation' }}
      </OraButton>
    </div>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraButton variant="text" size="m" class="flex-1" @click="emit('close')">
          {{ done || family.rotating ? 'Close' : 'Not now' }}
        </OraButton>
        <OraButton v-if="!done" size="m" class="flex-1" :disabled="family.rotating" @click="rotate">
          {{ family.rotating ? 'Rotating…' : 'Rotate key' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
