<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import ChatsWorkspace from '../../components/chats/ChatsWorkspace.vue'

const route = useRoute('/chat/:id')
const chatId = computed(() => String(route.params.id))
const messageId = computed(() => typeof route.query.messageId === 'string' ? route.query.messageId : undefined)
const messageUuid = computed(() => typeof route.query.messageUuid === 'string' ? route.query.messageUuid : undefined)
</script>

<template>
  <ChatsWorkspace
    :route-chat-id="chatId"
    :target-message-id="messageId"
    :target-message-uuid="messageUuid"
  />
</template>
