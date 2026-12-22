import { Link } from 'wouter'

export default function SupportPage() {
  return (
    <main className="min-h-screen bg-background px-4 pt-6">
      <article className="mx-auto max-w-2xl space-y-6">
        <header>
          <h1 className="font-heading text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Support</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-subtext)' }}>
            BazaarNet support for Pioneers. We reply to marketplace questions about listings, orders, and account access.
          </p>
        </header>

        <section className="rounded-2xl p-4 shadow-card" style={{ backgroundColor: 'var(--color-card-bg)' }}>
          <h2 className="font-heading text-base font-bold" style={{ color: 'var(--color-text)' }}>Contact</h2>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            Email{' '}
            <a href="mailto:support@bazaarnet.app" className="font-semibold" style={{ color: 'var(--color-gold)' }}>
              support@bazaarnet.app
            </a>
            . Include your Pi username, the listing or order id, and what you expected to happen.
            We aim to reply within 2 business days.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Before you write</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            <li>BazaarNet never asks for your Pi wallet passphrase.</li>
            <li>Sign-in only works inside the Pi Browser.</li>
            <li>Community showcase cards are samples. They cannot be purchased.</li>
            <li>Refund rules are on the <Link href="/refund" className="font-semibold" style={{ color: 'var(--color-gold)' }}>refunds</Link> page.</li>
          </ul>
        </section>
      </article>
    </main>
  )
}
