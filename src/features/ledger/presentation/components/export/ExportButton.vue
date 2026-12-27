<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconDownload from '@/core/designsystem/icons/IconDownload.vue'
</script>

<!-- Opens the export of a report: in its heading, or on a phone under it. -->
<template>
  <OraButton variant="tonal" aria-haspopup="dialog">
    <IconDownload />
    Export
  </OraButton>
</template>
