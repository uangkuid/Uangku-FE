<script setup lang="ts">
import { computed, onUnmounted, ref, useId } from 'vue'
import IconClock from '@/core/designsystem/icons/IconClock.vue'
import IconCopy from '@/core/designsystem/icons/IconCopy.vue'
import IconKey from '@/core/designsystem/icons/IconKey.vue'
import IconRefresh from '@/core/designsystem/icons/IconRefresh.vue'
import IconShield from '@/core/designsystem/icons/IconShield.vue'
import QrCode from '@/features/family/presentation/components/QrCode.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraDivider from '@/core/designsystem/divider/OraDivider.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { familyInviteUseCases } from '@/features/family/di'
import type { FamilyInvitation, InviteCode } from '@/features/family/domain/model/familyInvites'
import { familyErrorCopy } from '@/features/family/presentation/familyErrorCopy'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const emit = defineEmits<{ close: [] }>()

const session = useSessionStore()
const family = useFamilyStore()
const codeId = useId()
const keyId = useId()

/** An invitation lasts 5 minutes (`FamilyInvitation.expiresAt`); its code and QR change every 30 s. */
type Phase = 'form' | 'creating' | 'live' | 'expired'
const phase = ref<Phase>('form')
const secretKey = ref('')
const error = ref('')
const current = ref<InviteCode | null>(null)
const left = ref(0)
const total = ref(1)
const copied = ref(false)

const familyName = computed(() => {
  const name = family.details?.name
  return name ? sealedNameText(name, 'Your family') : 'Your family'
})

/** The name the invited person sees as the inviter's: the user's own name in the family, else the account's. */
const inviterName = computed(() => {
  const own = family.members.find((member) => member.userId === session.user?.id)
  const fallback = session.user?.name ?? 'A family admin'
  return own ? sealedNameText(own.name, fallback) : fallback
})

const low = computed(() => left.value <= 60)
const timeLeft = computed(() => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(Math.floor(left.value / 60))}:${pad(left.value % 60)}`
})
/** `K7QP2MXD` is shown as `K7QP-2MXD`. */
const shownCode = computed(() => {
  const code = current.value?.code ?? ''
  return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
})
/** Announced at the two moments that matter, not every second. */
const announcement = computed(() => {
  if (phase.value === 'expired') return 'The invitation has expired. Create a new one.'
  return phase.value === 'live' && left.value === 60 ? 'One minute left on this invitation.' : ''
})

let invitation: FamilyInvitation | null = null
let timer: ReturnType<typeof setInterval> | undefined
let refreshing = false

function stop() {
  clearInterval(timer)
  timer = undefined
  invitation?.close()
  invitation = null
  current.value = null
}

function expire() {
  stop()
  secretKey.value = ''
  left.value = 0
  phase.value = 'expired'
}

/** Asks for the code and QR that are good now; the invitation's keys never leave the device. */
async function refresh() {
  const open = invitation
  if (!open || refreshing) return
  refreshing = true
  try {
    const next = await open.current()
    if (invitation === open) {
      // "Code copied." is about the code that was copied, not about the one that replaces it.
      if (next.code !== current.value?.code) copied.value = false
      current.value = next
    }
  } catch {
    // Ended (`gone`), or the session did: the invitation is no more.
    if (invitation === open) expire()
  } finally {
    refreshing = false
  }
}

function tick() {
  if (!invitation) return
  const remaining = invitation.expiresAt - Date.now()
  if (remaining <= 0) return expire()
  left.value = Math.ceil(remaining / 1000)
  if (current.value && Date.now() >= current.value.validUntil) void refresh()
}

async function create() {
  const id = family.familyId
  if (!id || phase.value === 'creating') return
  error.value = ''
  phase.value = 'creating'
  try {
    const key = secretKey.value.trim()
    const opened = await familyInviteUseCases.createInvite(id, {
      familyName: familyName.value,
      inviterName: inviterName.value,
      secretKey: key === '' ? null : key,
    })
    // The sheet was closed while it was made: nobody sees this invitation, so end it.
    if (phase.value !== 'creating') return opened.close()
    stop()
    invitation = opened
    total.value = Math.max(1, Math.ceil((opened.expiresAt - Date.now()) / 1000))
    copied.value = false
    // The key is in the QR now; nothing needs it again, so it does not stay in the field.
    secretKey.value = ''
    await refresh()
    if (phase.value !== 'creating' || invitation !== opened) return
    phase.value = 'live'
    tick()
    timer = setInterval(tick, 1000)
  } catch (failure) {
    phase.value = 'form'
    error.value = familyErrorCopy(failure, 'create the invitation')
  }
}

function again() {
  stop()
  error.value = ''
  copied.value = false
  phase.value = 'form'
}

async function copy() {
  const code = shownCode.value
  const copiedFrom = invitation
  // The acknowledgement belongs to the code that was written, not to one that replaced it meanwhile.
  const same = () => invitation === copiedFrom && shownCode.value === code
  try {
    await navigator.clipboard.writeText(code)
    if (same()) copied.value = true
  } catch {
    // The clipboard is unavailable or refused; the code stays on screen to be typed.
    if (same()) copied.value = false
  }
}

onUnmounted(() => {
  // Also ends a request that is still on its way (`create` sees the phase change).
  phase.value = 'form'
  stop()
  secretKey.value = ''
})
</script>

<template>
  <OraModalSheet title="Invite a New Member" :overline="familyName" @close="emit('close')">
    <form
      v-if="phase === 'form' || phase === 'creating'"
      id="invite-form"
      novalidate
      class="flex flex-col gap-5 px-7 pt-2 pb-6"
      @submit.prevent="create"
    >
      <p class="text-body-large text-on-surface-variant">
        Grow your family circle. You get a code to read out, and a QR code, that work for one person
        within 5 minutes.
      </p>
      <OraTextField
        :id="keyId"
        v-model="secretKey"
        label="Family Secret Key (optional)"
        :error="error"
        type="password"
        autocomplete="off"
        placeholder="Enter the Family Secret Key"
        supporting-text="Add it and the new member opens the family at once. Without it they enter the key themselves, or wait for an admin to give it. It is never stored."
        data-autofocus
        @update:model-value="error = ''"
      >
        <template #icon><IconKey /></template>
      </OraTextField>
      <p class="flex items-start gap-2 text-body-small text-on-surface-variant">
        <IconShield class="mt-px size-4 flex-none" />
        A new invitation replaces the one you made before.
      </p>
    </form>

    <div v-else class="flex flex-col gap-5 px-7 pt-2 pb-6">
      <p class="text-body-large text-on-surface-variant">
        Grow your family circle. Ask them to open
        <strong class="font-semibold text-on-surface">Family › Join</strong> in Uangku and type this
        code.
      </p>

      <div
        class="flex flex-col items-center gap-4 rounded-card bg-surface-container-lowest px-6 pt-7 pb-5"
      >
        <!-- A QR code stays dark on white in both themes, so that it can be scanned. -->
        <div
          class="relative size-62 rounded-corner-xl bg-white p-4 inset-ring inset-ring-outline-variant"
        >
          <div
            role="img"
            :aria-label="
              phase === 'expired' ? 'Expired invite QR code' : `Invite QR code for ${familyName}`
            "
            class="size-54 text-black"
            :class="phase === 'expired' && 'opacity-35 blur-sm'"
          >
            <QrCode v-if="current" :text="current.qrFrame" class="size-full" />
          </div>
          <div
            v-if="phase === 'expired'"
            class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center"
          >
            <span class="text-title-medium font-semibold text-black">Invitation expired</span>
            <OraButton @click="again">
              <IconRefresh />
              New invitation
            </OraButton>
          </div>
        </div>

        <span
          role="timer"
          aria-live="off"
          class="inline-flex h-9 items-center gap-2 rounded-full pr-3.5 pl-2.5 text-label-large"
          :class="
            phase === 'expired' || low
              ? 'bg-error-container text-on-error-container'
              : 'bg-secondary-container text-on-secondary-container'
          "
        >
          <IconClock class="size-4.5" />
          <span>{{ phase === 'expired' ? 'Invitation expired' : 'Valid for' }}</span>
          <b v-if="phase !== 'expired'" class="tabular-nums">{{ timeLeft }}</b>
        </span>
        <span aria-live="polite" class="sr-only">{{ announcement }}</span>
        <div
          aria-hidden="true"
          class="h-1 w-full overflow-hidden rounded-full bg-secondary-container"
        >
          <div
            class="h-full rounded-full [transition:width_1s_linear] motion-reduce:transition-none"
            :class="low ? 'bg-error' : 'bg-primary'"
            :style="{ width: `${(left / total) * 100}%` }"
          ></div>
        </div>
      </div>

      <OraDivider>or share an invite code</OraDivider>

      <div class="flex flex-col gap-2">
        <span :id="codeId" class="text-label-large">Invite code</span>
        <div
          class="flex h-14 items-center gap-2 rounded-field bg-surface-container-highest pr-2 pl-4.5"
          :class="phase === 'expired' && 'opacity-50'"
        >
          <span
            :aria-labelledby="codeId"
            data-testid="invite-code"
            class="flex-1 text-title-medium font-semibold tracking-[3px] tabular-nums"
          >
            {{ phase === 'expired' ? '••••-••••' : shownCode }}
          </span>
          <OraIconButton label="Copy invite code" :disabled="phase === 'expired'" @click="copy">
            <IconCopy />
          </OraIconButton>
        </div>
        <span role="status" class="min-h-4 text-body-small text-on-surface-variant">
          {{ copied && phase !== 'expired' ? 'Code copied.' : '' }}
        </span>
      </div>

      <p class="flex items-start gap-2 text-body-small text-on-surface-variant">
        <IconShield class="mt-px size-4 flex-none" />
        Share it only with people you trust. The code changes every 30 seconds, and the invitation
        admits one person.
      </p>
    </div>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraButton variant="outlined" size="m" class="flex-1!" @click="emit('close')">
          Done
        </OraButton>
        <OraButton
          v-if="phase === 'form' || phase === 'creating'"
          type="submit"
          form="invite-form"
          variant="tonal"
          size="m"
          class="flex-[1.4]!"
          :disabled="phase === 'creating'"
        >
          {{ phase === 'creating' ? 'Creating…' : 'Create invitation' }}
        </OraButton>
        <OraButton v-else variant="tonal" size="m" class="flex-[1.4]!" @click="again">
          <IconRefresh />
          New invitation
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
