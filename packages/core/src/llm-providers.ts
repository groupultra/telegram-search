export interface LLMProviderPreset {
  label: string
  apiBase: string
  alternateApiBases?: readonly string[]
  defaultModel: string
  models: string[]
}

export const LLM_PROVIDERS = {
  openai: {
    label: 'OpenAI',
    apiBase: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'o3-mini'],
  },
  minimax: {
    label: 'MiniMax',
    apiBase: 'https://api.minimax.io/v1',
    alternateApiBases: ['https://api.minimax.cn/v1', 'https://api.minimaxi.com/v1'],
    defaultModel: 'MiniMax-M3.1-Flash',
    models: ['MiniMax-M3.1-Flash', 'MiniMax-M4', 'MiniMax-M3'],
  },
} as const satisfies Record<string, LLMProviderPreset>

export type LLMProviderKey = keyof typeof LLM_PROVIDERS

export const LLM_PROVIDER_KEYS = Object.keys(LLM_PROVIDERS) as LLMProviderKey[]

/**
 * Detect provider key from an API base URL.
 * Returns `undefined` for unrecognised or custom endpoints.
 */
export function detectProviderFromApiBase(apiBase: string): LLMProviderKey | undefined {
  const endpoint = apiBase.endsWith('/') ? apiBase.slice(0, -1) : apiBase
  return LLM_PROVIDER_KEYS.find((key) => {
    const preset: LLMProviderPreset = LLM_PROVIDERS[key]
    return endpoint === preset.apiBase || preset.alternateApiBases?.includes(endpoint)
  })
}
