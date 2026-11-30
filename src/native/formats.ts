export type DocumentFormat = 'docx' | 'docm' | 'dotx' | 'doc'

export function documentFormat(fileType: string | undefined): DocumentFormat {
  const value = (fileType ?? '').toLowerCase()
  if (value === 'doc') {
    return 'doc'
  }
  if (value === 'docm') {
    return 'docm'
  }
  if (value === 'dotx') {
    return 'dotx'
  }
  return 'docx'
}

export function isLegacyDoc(fileType: string | undefined): boolean {
  return documentFormat(fileType) === 'doc'
}

export function documentMime(format: DocumentFormat): string {
  switch (format) {
    case 'doc':
      return 'application/msword'
    case 'docm':
      return 'application/vnd.ms-word.document.macroEnabled.12'
    case 'dotx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.template'
    default:
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }
}

export function copyName(format: DocumentFormat): string {
  return `Orca Word 副本.${format}`
}
