export const WHITE_SCREEN_MESSAGE = 'WhiteScreenError: application root remained empty after load'
export const WHITE_SCREEN_DELAY_MS = 10_000

export interface RootVisualState {
  exists: true
  childElementCount: number
  textLength: number
  width: number
  height: number
  display: string
  visibility: string
  opacity: number
}

export function shouldReportWhiteScreen(state: RootVisualState | null): boolean {
  if (!state) return true
  if (state.childElementCount === 0 && state.textLength === 0) return true
  if (state.display === 'none' || state.visibility === 'hidden' || state.opacity === 0) return true
  return state.width <= 0 || state.height <= 0
}

export function readRootVisualState(root: Element | null): RootVisualState | null {
  if (!root) return null
  const rect = root.getBoundingClientRect()
  const style = window.getComputedStyle(root)
  return {
    exists: true,
    childElementCount: root.childElementCount,
    textLength: (root.textContent || '').trim().length,
    width: rect.width,
    height: rect.height,
    display: style.display,
    visibility: style.visibility,
    opacity: Number(style.opacity),
  }
}
