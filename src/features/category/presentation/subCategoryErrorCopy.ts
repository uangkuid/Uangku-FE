import { ApiError } from '@/core/network/ApiError'
import { DuplicateSubCategoryName } from '../domain/DuplicateSubCategoryName'

export function duplicateNameCopy(name: string): string {
  return `Sub category ${name} already exists.`
}

/** What the user reads when saving a subcategory fails: our own words, never the server's message. */
export function subCategoryErrorCopy(error: unknown, name: string): string {
  if (error instanceof DuplicateSubCategoryName) return duplicateNameCopy(name)
  if (error instanceof ApiError) {
    if (error.isNetworkError) {
      return 'Couldn’t save the sub category. Check your connection and try again.'
    }
    // The backend has no code for this, only its sentence.
    if (error.status === 400 && error.message.endsWith('already exists')) {
      return duplicateNameCopy(name)
    }
    if (error.status === 429) return 'Too many tries. Wait a moment, then try again.'
  }
  return 'Couldn’t save the sub category. Try again.'
}
