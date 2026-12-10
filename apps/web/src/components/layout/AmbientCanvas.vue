<script setup lang="ts">
import { useAmbientMode } from '../../composables/use-ambient-mode'

const { ambientDimmed, ambientMode } = useAmbientMode()
</script>

<template>
  <!-- The one background of the whole app: a slow aurora that follows the current mode, plus film grain -->
  <div
    class="ambient"
    :data-mode="ambientMode"
    :data-dimmed="ambientDimmed"
    aria-hidden="true"
  >
    <div class="ambient-aurora">
      <i class="blob blob-1" />
      <i class="blob blob-2" />
      <i class="blob blob-3" />
    </div>
    <div class="ambient-grain" />
  </div>
</template>

<style scoped>
.ambient {
  --aurora-1: var(--accent-solid);
  --aurora-2: var(--accent-2);
  --aurora-3: #19c2c2;

  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--surface-canvas);
  pointer-events: none;
  transition: background-color 0.5s var(--ease-out);
}

.ambient[data-mode='ask'] {
  --aurora-1: #8d6bff;
  --aurora-2: #ff6bb5;
  --aurora-3: #4d8dff;
}

.ambient[data-mode='photos'] {
  --aurora-1: #ff9d4d;
  --aurora-2: #ff5d8f;
  --aurora-3: #ffc94d;
}

.ambient-aurora {
  position: absolute;
  inset: 0;
  opacity: var(--aurora-opacity);
  transition: opacity 0.8s var(--ease-out);
}

.ambient[data-dimmed='true'] .ambient-aurora {
  opacity: calc(var(--aurora-opacity) * 0.55);
}

.blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(90px);
  transition: background-color 1.2s var(--ease-out);
  will-change: transform;
}

.blob-1 {
  top: -22%;
  left: 8%;
  width: 48%;
  height: 54%;
  background: var(--aurora-1);
  animation: ambient-drift-1 26s ease-in-out infinite alternate;
}

.blob-2 {
  top: -16%;
  right: 2%;
  width: 44%;
  height: 50%;
  background: var(--aurora-2);
  animation: ambient-drift-2 32s ease-in-out infinite alternate;
}

.blob-3 {
  bottom: -34%;
  left: 24%;
  width: 56%;
  height: 46%;
  background: var(--aurora-3);
  animation: ambient-drift-3 38s ease-in-out infinite alternate;
}

.ambient-grain {
  position: absolute;
  inset: 0;
  opacity: var(--grain-opacity);
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
}

@keyframes ambient-drift-1 {
  to {
    transform: translate(11%, 9%) scale(1.15);
  }
}

@keyframes ambient-drift-2 {
  to {
    transform: translate(-12%, 11%) scale(0.9);
  }
}

@keyframes ambient-drift-3 {
  to {
    transform: translate(9%, -10%) scale(1.1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .blob {
    animation: none;
  }
}
</style>
