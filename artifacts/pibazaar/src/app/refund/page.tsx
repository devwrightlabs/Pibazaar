import { Link } from 'wouter'

export default function RefundPage() {
  return (
    <main className="min-h-screen bg-background px-4 pt-6">
      <article className="mx-auto max-w-2xl space-y-6">
        <header>
          <h1 className="font-heading text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Refunds</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-subtext)' }}>Last updated: December 22, 2026</p>
        </header>

        <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
          BazaarNet holds Pi in escrow until the buyer confirms the item arrived as described, or until
          the automatic release window ends. A refund is a return of that escrowed Pi to the buyer.
        </p>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>When a refund can be requested</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            <li>The seller cancels before shipping or meetup.</li>
            <li>The item does not arrive, or it is materially different from the listing photos and description.</li>
            <li>A digital delivery was not provided after payment was confirmed.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>How to ask</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            Open the order, start a dispute while the Pi is still in escrow, and describe what went wrong.
            If the order is already released, contact{' '}
            <Link href="/support" className="font-semibold" style={{ color: 'var(--color-gold)' }}>Support</Link>
            {' '}with the order id. Released Pi cannot always be reversed on-chain.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="font-heading text-lg font-bold" style={{ color: 'var(--color-text)' }}>Fees</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
            The platform fee shown on the listing is part of the checkout total. If a purchase is refunded
            before release, the escrowed amount returns to the buyer. Listing fees for publishing an item
            are not refunded after the listing goes live, except when BazaarNet could not publish it.
          </p>
        </section>

        <p className="text-sm leading-relaxed" style={{ color: 'var(--color-subtext)' }}>
          BazaarNet never asks for your wallet passphrase to process a refund.
        </p>
      </article>
    </main>
  )
}
