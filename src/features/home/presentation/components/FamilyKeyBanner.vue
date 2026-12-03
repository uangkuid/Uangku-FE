<script setup lang="ts">
import IconClose from '@/core/designsystem/icons/IconClose.vue'
import IconInfo from '@/core/designsystem/icons/IconInfo.vue'
import OraBanner from '@/core/designsystem/banner/OraBanner.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'

defineEmits<{ enter: []; dismiss: [] }>()
</script>

<!--
  Tells that the family's data is hidden until the Family Key is entered (`Home — Family key
  required`). The dismiss button only hides it for now; the Family screen stays locked.
-->
<template>
  <OraBanner
    role="status"
    class="flex items-start gap-3 border border-primary/60 max-sm:flex-wrap"
    aria-label="Family data unavailable"
  >
    <IconInfo class="mt-0.5 size-6 flex-none" />
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <p class="text-title-small font-semibold">Family data unavailable</p>
      <p class="text-body-medium font-normal">
        Your Family Key is required to access family-related data, including transactions and
        wallets. Without it, this information cannot be displayed.
      </p>
      <OraButton variant="text" size="xs" class="-ml-3 self-start" @click="$emit('enter')">
        Enter Family Key
      </OraButton>
    </div>
    <OraIconButton label="Dismiss" size="xs" class="flex-none" @click="$emit('dismiss')">
      <IconClose />
    </OraIconButton>
  </OraBanner>
</template>
