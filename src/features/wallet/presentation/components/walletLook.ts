import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'

/* [glyph background and text, share bar] */
const tones = [
  ['bg-primary-container text-on-primary-container', 'bg-primary'],
  ['bg-tertiary-container text-on-tertiary-container', 'bg-tertiary'],
  ['bg-secondary-container text-on-secondary-container', 'bg-secondary'],
  ['bg-success-container text-on-success-container', 'bg-success'],
  ['bg-warning-container text-on-warning-container', 'bg-warning'],
  ['bg-info-container text-on-info-container', 'bg-info'],
] as const

const shapes = [
  'rounded-full',
  'rounded-corner-lg',
  'rounded-[50%_50%_50%_16px]',
  'rounded-[26px_8px]',
  'rounded-[50%_16px_50%_16px]',
]

/** A wallet's part of the total, as written: `12,5%`. */
export function formatShare(share: number) {
  return `${share.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

/**
 * The colors and shape of a wallet's glyph, which its place in the list decides. Family wallets are
 * always tertiary, and sleeping ones and those that don't open neutral.
 */
export function walletLook(wallet: WalletAccount, index: number) {
  const [glyph, bar] =
    wallet.sleeping || wallet.unreadable
      ? ['bg-surface-container-highest text-on-surface-variant', 'bg-outline']
      : tones[wallet.family ? 1 : index % tones.length]!
  return { glyph, bar, shape: shapes[index % shapes.length]! }
}
