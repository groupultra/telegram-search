export type ControlSize = 'sm' | 'md' | 'lg'

export const CONTROL_HEIGHT: Record<ControlSize, string> = {
  sm: 'h-7 text-xs',
  md: 'h-8.5 text-[13px]',
  lg: 'h-10 text-sm',
}

export const CONTROL_RADIUS: Record<ControlSize, string> = {
  sm: 'rounded-[7px]',
  md: 'rounded-[8px]',
  lg: 'rounded-[10px]',
}

export const FLOATING_PANEL_CLASS = 'z-50 overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-[var(--surface-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-overlay)] backdrop-blur-xl'

export const MENU_ITEM_CLASS = 'relative flex cursor-pointer select-none items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[13px] text-[var(--fg-primary)] outline-none transition-colors duration-150 focus:bg-[var(--surface-hover)] data-[highlighted]:bg-[var(--surface-hover)] data-[disabled]:pointer-events-none data-[disabled]:opacity-45'

export const MENU_LABEL_CLASS = 'px-2.5 py-1.5 text-[11px] font-medium tracking-[0.04em] uppercase text-[var(--fg-tertiary)]'

export const MENU_SEPARATOR_CLASS = '-mx-1 my-1 h-px bg-[var(--border-subtle)]'
