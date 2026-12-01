<script setup lang="ts">
import { RouterLink } from 'vue-router'
import FamilyBenefits from '@/features/family/presentation/components/FamilyBenefits.vue'
import FamilyFlowLayout from '@/features/family/presentation/components/FamilyFlowLayout.vue'
import FamilyNetworkPanel from '@/features/family/presentation/components/FamilyNetworkPanel.vue'
import IconJoin from '@/core/designsystem/icons/IconJoin.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
</script>

<template>
  <FamilyFlowLayout phone-title="Family">
    <template #panel><FamilyNetworkPanel :badge="IconPlus" /></template>

    <span class="text-label-large text-on-surface-variant max-sm:hidden">Family</span>
    <div class="-mt-3 flex flex-col gap-4 max-sm:mt-0">
      <h1
        class="font-display text-display-small font-bold max-sm:text-headline-small max-sm:font-bold"
      >
        Create Your Family, Share Your Finances
      </h1>
      <p class="text-body-large text-on-surface-variant">
        With Family Sharing, you can securely share your wallet and transactions with up to 5 family
        members. Manage budgets together while keeping everything private &amp; secure.
      </p>
      <FamilyBenefits class="mt-2" />
      <div class="mt-4 flex flex-wrap gap-3">
        <OraButton
          :as="RouterLink"
          :to="{ name: 'family-join' }"
          variant="outlined"
          size="m"
          class="flex-1! border-outline!"
        >
          <IconJoin class="size-5!" />
          Join
        </OraButton>
        <OraButton :as="RouterLink" :to="{ name: 'family-create' }" size="m" class="flex-[1.4]!">
          <IconPlus class="size-5!" stroke-width="2.4" />
          Create
        </OraButton>
      </div>
    </div>
  </FamilyFlowLayout>
</template>
