import { computed, reactive, ref, shallowReactive, watch } from 'vue'
import { defineStore } from 'pinia'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import type { Category, CategoryType, SubCategory } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { categoryUseCases } from '../../di'
import { byName } from '../../domain/usecase/categories'

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface CachedList<Item> {
  status: LoadStatus
  items: Item[]
}

/** How long a list is good for. The icons' URLs expire, so it must not live as long as the tab. */
export const MAX_AGE_MS = 60 * 60 * 1000

/**
 * A list filled by `fetchItems`. `load` does nothing while the list is fresh, and callers share a
 * request already on its way. A stale list stays on show while it is read again, also when that
 * fails; a list that never arrived turns to `error`, and the next `load` tries again. A trusted
 * device shows its copy, `name`, until there is an answer. `userId` tells whose list it is, and
 * `onRead` hears what the server answered.
 */
function cachedList<Item>(
  name: string,
  userId: () => string | undefined,
  fetchItems: () => Promise<Item[]>,
  onRead?: (items: Item[]) => void,
) {
  const list = reactive({ status: 'idle', items: [] }) as CachedList<Item>
  let pending: Promise<void> | null = null
  let loadedAt = -Infinity
  let failed = false
  /** Counts the changes made here, so that an answer asked before one is dropped. */
  let changes = 0
  const copies = useSavedCopiesStore()

  async function showCopy(): Promise<void> {
    if (!offlineCache.available) return
    const asker = userId()
    const saved = await offlineCache.read<Item[]>(name)
    if (!saved || list.status !== 'loading' || userId() !== asker) return
    list.items = saved.value
    list.status = 'ready'
    copies.show(name, saved.savedAt)
  }

  function load(): Promise<void> {
    if (pending) return pending
    if (Date.now() - loadedAt < MAX_AGE_MS) return Promise.resolve()
    let copy: Promise<void> | null = null
    if (list.status !== 'ready') {
      list.status = 'loading'
      copy = showCopy()
    }
    const asker = userId()
    const asked = changes
    const request: Promise<void> = fetchItems()
      .then(
        (items) => {
          if (asked !== changes) return
          list.items = items
          list.status = 'ready'
          loadedAt = Date.now()
          failed = false
          if (userId() !== asker) return
          copies.settle(name)
          void offlineCache.write(name, items, loadedAt)
          onRead?.(items)
        },
        async () => {
          await copy
          if (asked !== changes) return
          failed = true
          if (userId() === asker) copies.fail(name)
          if (list.status !== 'ready') list.status = 'error'
        },
      )
      .finally(() => {
        if (pending === request) pending = null
      })
    pending = request
    return request
  }

  /**
   * Reads the list again after a change was sent to the server, to show what it has. `apply` shows
   * the change at once. One that failed has none, and leaves the copy as old as it was.
   */
  function change(apply?: (items: Item[]) => Item[]) {
    changes++
    pending = null
    loadedAt = -Infinity
    if (apply && list.status === 'ready') {
      list.items = apply(list.items)
      void offlineCache.write(name, list.items)
    }
    void load()
  }

  /** Asks again for a list whose last request failed, or got no answer yet. */
  function retry() {
    if (failed || (list.status !== 'idle' && loadedAt === -Infinity)) void load()
  }

  return { list, load, retry, change }
}

const NOT_ASKED: CachedList<SubCategory> = { status: 'idle', items: [] }

/** The categories every screen shares, and each one's subcategories as they are asked for. */
export const useCategoriesStore = defineStore('categories', () => {
  const session = useSessionStore()

  const userId = () => session.user?.id
  const categories = cachedList<Category>('categories', userId, () =>
    categoryUseCases.getCategories(),
  )
  const subCategories = shallowReactive(
    new Map<string, ReturnType<typeof cachedList<SubCategory>>>(),
  )

  // Subcategories belong to a user: another account, or none, starts with an empty cache. A request
  // still on its way fills the list that was dropped. The categories are public and stay.
  watch(
    () => session.user?.id,
    () => {
      subCategories.clear()
      doubted.clear()
    },
    { flush: 'sync' },
  )

  useSavedCopiesStore().onRefresh(() => {
    categories.retry()
    for (const entry of subCategories.values()) entry.retry()
  })

  const status = computed(() => categories.list.status)
  const list = computed(() => categories.list.items)

  function ofType(type: CategoryType) {
    return list.value.filter((category) => category.type === type)
  }

  function subCategoriesOf(categoryId: string): CachedList<SubCategory> {
    return subCategories.get(categoryId)?.list ?? NOT_ASKED
  }

  function loadSubCategories(categoryId: string) {
    let entry = subCategories.get(categoryId)
    if (!entry) {
      entry = cachedList(
        `subcategories:${categoryId}`,
        userId,
        () => categoryUseCases.getSubCategories(categoryId),
        confirmRenames,
      )
      subCategories.set(categoryId, entry)
    }
    return entry.load()
  }

  /** While one is on its way, its sheet stays open. */
  const savingSubCategory = ref(false)
  const renameListeners = new Set<(subCategory: SubCategory) => void>()

  /** Those whose rename failed: the server may have it all the same, which the next read tells. */
  const doubted = new Set<string>()

  function notifyRenamed(subCategory: SubCategory) {
    for (const listener of renameListeners) listener(subCategory)
  }

  function confirmRenames(items: SubCategory[]) {
    for (const item of items) if (doubted.delete(item.id)) notifyRenamed(item)
  }

  /** For what keeps a subcategory's name with it, like the transactions. */
  function onSubCategoryRenamed(listener: (subCategory: SubCategory) => void) {
    renameListeners.add(listener)
  }

  /**
   * Sends a change to a category's subcategories and shows it. A failed one may still have been
   * made, since only the answer can be lost, so then the list is read again too.
   */
  async function saveSubCategory(
    categoryId: string,
    send: () => Promise<SubCategory>,
    onFailure?: () => void,
  ) {
    const asker = userId()
    savingSubCategory.value = true
    try {
      const saved = await send()
      if (userId() !== asker) return saved
      subCategories
        .get(categoryId)
        ?.change((items) => [...items.filter(({ id }) => id !== saved.id), saved].sort(byName))
      return saved
    } catch (error) {
      if (userId() === asker) {
        onFailure?.()
        subCategories.get(categoryId)?.change()
      }
      throw error
    } finally {
      savingSubCategory.value = false
    }
  }

  async function createSubCategory(categoryId: string, name: string): Promise<void> {
    await saveSubCategory(categoryId, () => categoryUseCases.createSubCategory(categoryId, name))
  }

  async function renameSubCategory(subCategory: SubCategory, name: string): Promise<void> {
    const asker = userId()
    const saved = await saveSubCategory(
      subCategory.categoryId,
      () => categoryUseCases.renameSubCategory(subCategory, name),
      () => doubted.add(subCategory.id),
    )
    if (userId() === asker) notifyRenamed(saved)
  }

  return {
    status,
    list,
    load: categories.load,
    ofType,
    subCategoriesOf,
    loadSubCategories,
    savingSubCategory,
    createSubCategory,
    renameSubCategory,
    onSubCategoryRenamed,
  }
})
