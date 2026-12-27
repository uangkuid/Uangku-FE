<script setup lang="ts">
import { onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { pinUseCases } from '@/features/auth/di'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { usePinUnlockOfferStore } from '@/features/auth/presentation/stores/pinUnlockOffer'
import OtpField from './OtpField.vue'

const offer = usePinUnlockOfferStore()
const formId = useId()
const form = useTemplateRef('form')
const pin = ref('')
const wrong = ref('')
const failure = ref('')
/** The server takes no PIN until the next sign-in with the password. */
const blocked = ref(false)

const focusField = () => form.value?.querySelector('input')?.focus({ preventScroll: true })
onMounted(focusField)
watch(pin, (value) => {
  if (!value) return
  wrong.value = ''
  failure.value = ''
})

async function turnOn() {
  if (offer.saving || blocked.value || pin.value.length < PIN_LENGTH) return
  offer.saving = true
  wrong.value = ''
  failure.value = ''
  try {
    await pinUseCases.enrolUnlock(pin.value)
    offer.close()
  } catch (error) {
    const reason = reasonOf(error)
    const message = authErrorMessage(reason)
    if (reason.kind === 'wrongPin') {
      pin.value = ''
      wrong.value = message
      focusField()
    } else {
      blocked.value = reason.kind === 'pinBlocked'
      failure.value = message
    }
  } finally {
    offer.saving = false
  }
}

/** However it is closed, the user is not asked again for a while. */
function decline() {
  if (offer.saving) return
  if (!blocked.value) pinUseCases.declineUnlock()
  offer.close()
}
</script>

<!-- Offered after a sign-in with the password: the account's PIN unlocks this device from then on. -->
<template>
  <OraModalSheet title="Unlock with your PIN" overline="This device" @close="decline">
    <form
      :id="formId"
      ref="form"
      class="flex flex-col gap-4 px-7 pt-2 pb-6"
      @submit.prevent="turnOn"
    >
      <p class="text-body-medium text-on-surface-variant">
        Enter your PIN to use it instead of your password the next time Orata is locked on this
        device. We'll still ask for your password every 30 days.
      </p>
      <OtpField v-model="pin" :length="PIN_LENGTH" :error="wrong" mask>
        <template #label>PIN</template>
      </OtpField>
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </form>

    <template #footer>
      <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
        <OraButton
          variant="outlined"
          size="m"
          class="border-outline!"
          :disabled="offer.saving"
          @click="decline"
        >
          {{ blocked ? 'Close' : 'Not now' }}
        </OraButton>
        <OraButton
          type="submit"
          size="m"
          :form="formId"
          :disabled="offer.saving || blocked || pin.length < PIN_LENGTH"
          :aria-busy="offer.saving"
        >
          {{ offer.saving ? 'Turning on…' : 'Use PIN' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
