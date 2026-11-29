export type ThemeSetting = 'auto' | 'light' | 'dark'
export type PaperMode = 'document' | 'warm' | 'dark'
export type Density = 'comfortable' | 'compact'
export type FontLoadMode = 'auto' | 'always' | 'never'
export type ColorMode = 'light' | 'dark'

export interface WordSettings {
  theme: ThemeSetting
  paper: PaperMode
  density: Density
  showMenuBar: boolean
  showRuler: boolean
  zoom: number
  defaultDocumentFont: string
  reviewAuthor: string
  loadSystemFontBytes: FontLoadMode
  fontByteLimitMB: number
  libreOfficePath: string
  legacyDoc: boolean
}

export const DEFAULT_SETTINGS: WordSettings = {
  theme: 'auto',
  paper: 'document',
  density: 'comfortable',
  showMenuBar: false,
  showRuler: false,
  zoom: 120,
  defaultDocumentFont: '等线',
  reviewAuthor: 'Kevin-ssss',
  loadSystemFontBytes: 'auto',
  fontByteLimitMB: 48,
  libreOfficePath: '',
  legacyDoc: true
}

export interface FontStatus {
  state: 'idle' | 'loading' | 'ready' | 'partial' | 'error'
  loaded: number
  total: number
  message?: string
}

export interface DocStatus {
  available: boolean
  engine: string | null
  path: string | null
}

export interface CoexistStatus {
  checked: boolean
  conflict: boolean
  plugin?: {
    key: string
    name: string
    version: string
    status: string
  } | null
  error?: string
}

export type ConversionDirection = 'doc-to-docx' | 'docx-to-doc' | 'docx-to-pdf'

export interface TransferProgress {
  phase: 'upload' | 'convert' | 'download'
  done: number
  total: number
  label: string
}
