<script setup lang="ts">
import { ref, useId } from 'vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import IconEye from '@/core/designsystem/icons/IconEye.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconPassword from '@/core/designsystem/icons/IconPassword.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'

// Attributes belong on the password's input.
defineOptions({ inheritAttrs: false })

defineProps<{
  /** What the password is called here. */
  label: string
  placeholder: string
  /** This tab was unlocked with a passkey, so it does not have the Secret Key. */
  needsSecretKey: boolean
  passwordError: string
  secretKeyError: string
}>()

const password = defineModel<string>('password', { required: true })
const secretKey = defineModel<string>('secretKey', { required: true })
const shown = ref(false)
const secretKeyId = useId()
</script>

<!-- The current password, and the Secret Key where the tab does not have it, to prove who asks. -->
<template>
  <OraTextField
    id="current-password"
    v-model="password"
    :label="label"
    :type="shown ? 'text' : 'password'"
    autocomplete="current-password"
    :placeholder="placeholder"
    required
    :error="passwordError"
    v-bind="$attrs"
  >
    <template #icon><IconPassword /></template>
    <template #trailing>
      <OraIconButton
        :label="shown ? 'Hide password' : 'Show password'"
        :selected="shown"
        @click="shown = !shown"
      >
        <IconEye :off="shown" />
      </OraIconButton>
    </template>
  </OraTextField>
  <OraTextField
    v-if="needsSecretKey"
    :id="secretKeyId"
    v-model="secretKey"
    label="Secret Key"
    type="text"
    autocomplete="off"
    autocapitalize="characters"
    spellcheck="false"
    placeholder="Enter your Secret Key"
    required
    :error="secretKeyError"
  >
    <template #icon><IconKey /></template>
  </OraTextField>
</template>
