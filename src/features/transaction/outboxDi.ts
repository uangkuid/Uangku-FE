import { OutboxRepositoryImpl } from './data/OutboxRepositoryImpl'
import type { OutboxRepository } from './domain/OutboxRepository'

/** Apart from `di.ts`: the sign-out needs the queue too, and nothing else of this feature. */
export const outboxRepository: OutboxRepository = new OutboxRepositoryImpl()
