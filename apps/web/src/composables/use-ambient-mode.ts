import { ref } from 'vue'

export type AmbientMode = 'search' | 'ask' | 'photos'

// Shared across the layout's canvas and whichever page is driving it, so the
// aurora can follow what the user is doing without prop drilling through RouterView.
const ambientMode = ref<AmbientMode>('search')
const ambientDimmed = ref(false)

export function useAmbientMode() {
  function setAmbient(mode: AmbientMode, dimmed: boolean) {
    ambientMode.value = mode
    ambientDimmed.value = dimmed
  }

  return {
    ambientDimmed,
    ambientMode,
    setAmbient,
  }
}
