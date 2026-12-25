import { Link } from 'wouter'

export default function HelpPage() {
  return (
    <main className="min-h-screen bg-background px-4 pt-6">
      <article className="mx-auto max-w-2xl space-y-6">
        <header>
          <h1 className="font-heading text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Help</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-subtext)' }}>
            How buying and selling works on BazaarNet.
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Sign in</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            Open BazaarNet in the Pi Browser and tap Login with Pi. BazaarNet uses Pi Auth only.
            There is no email or password account.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Browse and buy</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            Home and Browse show a two-column photo grid. Each card leads with the Pi price and a USD
            equivalent when a quote is available. Open a listing to see the seller, the fee breakdown,
            and the buy button.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Sell</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            Tap Sell, add at least one photo, a title, a category, and a Pi price. Your listing is saved
            to the BazaarNet database and appears in the marketplace once it is published.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Wallet safety</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            BazaarNet never asks for your passphrase. Payment confirmation happens inside Pi Wallet.
            If a page asks you to type a passphrase, leave it.
          </p>
        </section>

        <p className="text-sm" style={{ color: 'var(--color-subtext)' }}>
          Still stuck? Visit{' '}
          <Link href="/support" className="font-semibold" style={{ color: 'var(--color-gold)' }}>Support</Link>
          {' '}or read the{' '}
          <Link href="/refund" className="font-semibold" style={{ color: 'var(--color-gold)' }}>refund policy</Link>.
        </p>
      </article>
    </main>
  )
}
