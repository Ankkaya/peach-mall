interface ImportMeta { readonly env?: Record<string, string> }
declare const localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
declare function fetch(input: string, init?: RequestInit): Promise<Response>
declare class Headers { constructor(init?: HeadersInit); set(name: string, value: string): void; forEach(callback: (value: string, key: string) => void): void }
declare const uni: any
declare function definePage(options: Record<string, unknown>): void
declare module '*.vue' { import type { DefineComponent } from 'vue'; const component: DefineComponent<Record<string, never>, Record<string, never>, any>; export default component }
