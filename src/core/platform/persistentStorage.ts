let asked = false

/**
 * Asks the browser not to clear what this device keeps when space runs low, once per load. For when
 * something is here and nowhere else: Firefox asks the user, the others decide by themselves. Whatever
 * the answer, nothing changes for the app. Never rejects.
 */
export async function keepStorage(): Promise<void> {
  if (asked) return
  asked = true
  try {
    const { storage } = navigator
    if (!(await storage.persisted())) await storage.persist()
  } catch {
    // Not in this browser, or not over plain HTTP.
  }
}
