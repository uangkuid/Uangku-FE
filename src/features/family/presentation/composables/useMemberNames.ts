import { useSessionStore } from '@/core/session/sessionStore'
import { sealedNameText } from '../memberName'
import { useFamilyStore } from '../stores/family'

/** Names whoever recorded something: the user is "You", the others go by the name they are shown by. */
export function useMemberNames() {
  const session = useSessionStore()
  const family = useFamilyStore()

  return function nameOf(userId: string): string {
    if (userId === session.user?.id) return 'You'
    const member = family.members.find((other) => other.userId === userId)
    // Someone missing here left, or joined since the members were read.
    return member ? sealedNameText(member.name, 'Family member') : 'Family member'
  }
}
