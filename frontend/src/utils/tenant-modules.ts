import type { Menu } from '@/types'

export const isBusinessModule = (menu: Pick<Menu, 'code'>) => menu.code.startsWith('module:')

export function getBusinessModules(menus: Menu[]) {
  return menus.filter(isBusinessModule)
}

export function findModuleForPath(modules: Menu[], path: string) {
  return modules.find(module => containsPath(module, path))
}

export function findFirstMenuPath(menu: Menu): string | undefined {
  if (!menu.hidden && menu.type !== 'button' && menu.path) return menu.path
  for (const child of menu.children || []) {
    const path = findFirstMenuPath(child)
    if (path) return path
  }
  return undefined
}

function containsPath(menu: Menu, path: string): boolean {
  return menu.path === path || Boolean(menu.children?.some(child => containsPath(child, path)))
}
