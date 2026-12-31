// The Privacy Policy, word for word as in the design (`Side Sheet/Privacy Policy`), except the
// line on the remembered name and email, which the design does not have yet. The landing page
// shows the same text, so change them together.

export type PolicyBlock =
  | { type: 'text'; text: string }
  | { type: 'list'; items: string[] }
  /** The two cards: what is locked on the device, and what the server still reads. */
  | { type: 'visibility'; hidden: string[]; visible: string[] }

export interface PolicySection {
  title: string
  blocks: PolicyBlock[]
}

export const POLICY_INTRO =
  'This page says what data Orata collects, what is locked on your device, what we can see, and what your rights are.'

export const POLICY_UPDATED = 'Last updated: 31 December 2026'

export const POLICY_SECTIONS: PolicySection[] = [
  {
    title: 'Who we are',
    blocks: [
      {
        type: 'text',
        text: "Orata is a personal and family money tracker made by Oratakashi. On this page, “we” means the operator of Orata, the controller of your personal data under Indonesia's Law Number 27 of 2022 on Personal Data Protection (PDP Law).",
      },
      {
        type: 'text',
        text: 'This policy covers the Orata website, the web app, and the Android app once it is available.',
      },
    ],
  },
  {
    title: 'What we collect',
    blocks: [
      {
        type: 'list',
        items: [
          'Account data: your name, email address, and profile photo if you upload one.',
          'Security data: public keys, locked private keys, and a sign-in proof derived from your password and Secret Key. Your password and Secret Key are never sent to us. A PIN, if you use one, is stored as a hash.',
          'Money records: wallets, transactions, categories, subcategories, dates, and notes.',
          'Family data: membership, roles, invitations, and family activity history.',
          'Technical data: IP address (including the one logged with family activity), browser or device type, and server logs.',
          'Signed-in devices: a name for each one, such as “Chrome on Windows”, with when it signed in and when it was last active.',
          'Passkeys, if you add any: a name for each one, its public key, your private keys locked for it, and when it was added and last used. Your fingerprint and face never leave your device.',
        ],
      },
    ],
  },
  {
    title: 'What is locked and what we see',
    blocks: [
      {
        type: 'text',
        text: 'Amounts, notes, and wallet names are locked on your device before they are sent. We can still see other data, which the app needs in order to work.',
      },
      {
        type: 'visibility',
        hidden: [
          'Transaction amounts and notes',
          'Wallet names, starting balances, and balances',
          'Family name, and member names locked for the family',
          'Private keys and family keys',
        ],
        visible: [
          'Category, subcategory (including ones you type), and whether it is income or spending',
          'Dates, edit times, and version numbers',
          'Who owns a wallet, who is in a family, and who recorded an entry',
          'Your name, profile photo, and account status',
          'The devices you’re signed in on, and when they were last active',
          'The names of your passkeys, and when each was last used',
          'Your email address, locked with our own key so the support team can read it',
          'How many records there are and their size once locked',
        ],
      },
      {
        type: 'text',
        text: "We can read subcategory names, so don't put anything sensitive in them.",
      },
    ],
  },
  {
    title: 'How we use data',
    blocks: [
      {
        type: 'list',
        items: [
          'To create and keep your account, including sending verification codes by email.',
          'To store your records and show them to the people allowed to see them.',
          'To prevent abuse, for example by limiting sign-in attempts.',
          'To answer your questions and tell you important things about your account or the service.',
          'To meet legal obligations.',
        ],
      },
      {
        type: 'text',
        text: "Our grounds are the service agreement you accept when you register, your consent, our legitimate interest in keeping the service secure, and the law. We don't sell your data and we don't use it for advertising.",
      },
    ],
  },
  {
    title: 'Who can see your data',
    blocks: [
      {
        type: 'list',
        items: [
          "Family members and people you add to a wallet: that wallet's contents and your name. Personal wallets you don't share stay yours.",
          'The Orata team: the data the server can see, for support, security, and running the service.',
          'Service providers: servers, file storage, and Resend for sending email (your address and the message).',
          'Google Fonts: the home page loads fonts from Google, so Google receives your IP address when the page opens.',
          'Law enforcement, when the law requires it. We can only hand over locked data in its locked form.',
        ],
      },
      { type: 'text', text: 'Some service providers may process data outside Indonesia.' },
    ],
  },
  {
    title: 'What is stored on your device',
    blocks: [
      {
        type: 'list',
        items: [
          "One cookie that keeps you signed in on the web. Scripts on the page can't read it, and it lasts 7 days from its last renewal.",
          'If you ask the device to remember your Secret Key, your email and the locked Secret Key are kept in the browser.',
          'Your name and email are kept in the browser after you sign in, also once you sign out, until you choose Remove on the sign-in page.',
          'Public keys of accounts you have met, to detect if one gets replaced.',
          'Display choices, such as dark mode.',
        ],
      },
      { type: 'text', text: "We don't use advertising cookies or third-party analytics." },
    ],
  },
  {
    title: 'How long we keep data',
    blocks: [
      {
        type: 'text',
        text: 'We keep your account and records while your account is active. Deleted transactions are no longer shown, but they can stay on the server until the wallet or your account is deleted.',
      },
      {
        type: 'text',
        text: 'If you ask us to delete your account, we delete your data within 30 days, except what the law requires us to keep. Records in family wallets may remain available to other members. Backup copies disappear later, when they are overwritten.',
      },
    ],
  },
  {
    title: 'Your rights',
    blocks: [
      { type: 'text', text: 'Under the PDP Law, you may:' },
      {
        type: 'list',
        items: [
          'Learn about and ask for a copy of your personal data.',
          'Correct data that is wrong.',
          'Delete your data or your account.',
          'Withdraw consent, and ask us to pause or limit processing.',
          'Object to processing.',
          'Receive your data in a commonly used format.',
        ],
      },
      {
        type: 'text',
        text: "Send your request to support@orata.id from your account's email address. We answer within the time limits set by the PDP Law.",
      },
    ],
  },
  {
    title: 'Security and its limits',
    blocks: [
      {
        type: 'text',
        text: 'Amounts, notes, and wallet names are locked with AES-256-GCM, and connections use HTTPS. These are the limits you should know:',
      },
      {
        type: 'list',
        items: [
          "If you lose your password or Secret Key, your records can't be opened again, and we can't recover them.",
          '“Forgot password” creates new keys. Old data stays unreadable.',
          'On the web, a compromised server could send malicious code the next time you sign in.',
          'A compromised server could also delete or withhold data.',
        ],
      },
      {
        type: 'text',
        text: 'If personal data is breached, we notify you and the competent authority within 3 x 24 hours.',
      },
    ],
  },
  {
    title: 'Children',
    blocks: [
      {
        type: 'text',
        text: "Orata is meant for people aged 18 and over. If you are under 18, use Orata only with a parent's or guardian's consent.",
      },
    ],
  },
  {
    title: 'Changes and contact',
    blocks: [
      {
        type: 'text',
        text: 'If this policy changes, we update the date above. For major changes, we also tell you by email.',
      },
      { type: 'text', text: 'Send privacy questions to support@orata.id.' },
    ],
  },
]
