/**
 * Refund Policy — BazaarNet
 *
 * Dedicated /refund page (also served at /refunds). Mirrors Terms of Service
 * §6 "Refunds" and the §4 fee disclosure. Static legal page, phone-native layout.
 */

import { Link } from 'wouter'
import { ChevronLeft, ShieldCheck } from 'lucide-react'

const LAST_UPDATED = 'December 18, 2026'
const SUPPORT_EMAIL = 'devwrightlabs@gmail.com'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[16px] leading-[22px] font-semibold font-heading text-[#182026]">{title}</h2>
      {children}
    </section>
  )
}

const linkCls = 'text-[#0F6B73] font-semibold hover:underline'

export default function RefundPage() {
  return (
    <main
      className="min-h-screen w-full overflow-x-hidden bg-[#FFFFFF] text-[#182026] pb-32"
      style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
    >
      <div className="phone-shell">
        <header className="flex items-center gap-2 py-2 mb-4">
          <Link
            href="/"
            aria-label="Back"
            className="inline-flex items-center gap-1 min-h-[44px] -ml-2 pl-2 pr-3 rounded-full text-[#182026] hover:bg-[#F5EDE0] active:scale-95 transition shrink-0 text-[15px] font-semibold"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>Back</span>
          </Link>
        </header>

        <article className="space-y-6">
          <div className="space-y-1">
            <h1 className="text-[24px] leading-[30px] font-bold font-heading text-[#182026]">Refund Policy</h1>
            <p className="text-[13px] leading-[18px] text-[#5A6570]">Last updated: {LAST_UPDATED}</p>
          </div>

          {/* Customer refund rule — verbatim from Terms §6 */}
          <div className="rounded-2xl bg-[#F5EDE0] border border-[#EADFCF] p-4 space-y-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0F6B73]" aria-hidden="true" />
              <h2 className="text-[16px] leading-[22px] font-semibold font-heading text-[#182026]">
                Customer refund rule
              </h2>
            </div>
            <p id="refund-policy" className="text-[14px] leading-[22px] text-[#182026]">
              <strong>Customer refund rule:</strong> Buyers are entitled to a
              refund of the Pi paid for an order when the item is not delivered,
              is significantly different from its listing, arrives damaged, or the
              seller cancels the order. To request a refund, the buyer should
              contact the seller through the order chat and, if the issue is not
              resolved, open a dispute from the order page before confirming
              receipt. Opening a dispute marks the order as disputed so it is not
              treated as completed while the issue is reviewed. Refunds are
              agreed and settled between the buyer and seller in Pi, and are
              returned to the buyer's Pi wallet. Orders that were never funded
              can simply be cancelled and no payment is owed.
            </p>
          </div>

          <div className="space-y-6 text-[14px] leading-[22px] text-[#5A6570]">
            <Section title="When you can get a refund">
              <ul className="list-disc space-y-1 pl-5">
                <li>The item is not delivered.</li>
                <li>The item is significantly different from its listing.</li>
                <li>The item arrives damaged.</li>
                <li>The seller cancels the order.</li>
              </ul>
            </Section>

            <Section title="Escrow protection">
              <p>
                When you buy with escrow, your Pi payment is held in escrow for the
                order instead of going straight to the seller. This keeps the Pi
                protected while the order is on its way and while any issue is being
                reviewed.
              </p>
            </Section>

            <Section title="Delivery proof and buyer confirmation">
              <p>
                Sellers can add photo proof of delivery to the order. The escrow is
                released to the seller only after the buyer confirms receipt, so
                review your order carefully before you confirm. If something is
                wrong, open a dispute before confirming receipt.
              </p>
            </Section>

            <Section title="How to request a refund">
              <ol className="list-decimal space-y-2 pl-5">
                <li>
                  Open <Link href="/orders" className={linkCls}>My Orders</Link> and select the order.
                </li>
                <li>Contact the seller through the order chat to try to resolve the issue.</li>
                <li>
                  If it is not resolved, open a dispute from the order page before
                  confirming receipt. The order is marked as disputed so it is not
                  treated as completed while the issue is reviewed.
                </li>
                <li>
                  Track the dispute, add evidence, and follow the timeline in the{' '}
                  <Link href="/disputes" className={linkCls}>Dispute Resolution Center</Link>.
                </li>
                <li>
                  If you still need help, email{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className={linkCls}>{SUPPORT_EMAIL}</a>{' '}
                  with the order details.
                </li>
              </ol>
            </Section>

            <Section title="How refunds are paid">
              <p>
                Refunds are agreed and settled between the buyer and seller in Pi,
                and are returned to the buyer's Pi wallet. Orders that were never
                funded can simply be cancelled and no payment is owed.
              </p>
            </Section>

            <Section title="Fees">
              <p>BazaarNet charges the following fees:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong className="text-[#182026]">Listing fee:</strong> sellers pay a flat fee of 0.5 Pi to
                  publish a listing. The fee is shown on the publish button before you pay.
                </li>
                <li>
                  <strong className="text-[#182026]">Platform fee:</strong> a 2% platform fee is deducted from the
                  seller's payout when the escrow is released. It is not added to the
                  buyer's total, so the buyer pays the item price shown at checkout.
                </li>
              </ul>
              <p>There are no other BazaarNet fees.</p>
            </Section>

            <Section title="Contact">
              <p>
                If you have questions about refunds or an order, contact us through our{' '}
                <Link href="/support" className={linkCls}>Support page</Link>{' '}
                or by email at{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className={linkCls}>{SUPPORT_EMAIL}</a>.
                The full policy is also in{' '}
                <Link href="/terms" className={linkCls}>Terms of Service §6. Refunds</Link>.
              </p>
            </Section>
          </div>

          <footer className="border-t border-[#EADFCF] pt-4 text-[14px] flex flex-wrap items-center gap-y-2">
            <Link href="/terms" className={`${linkCls} inline-flex items-center min-h-[44px]`}>Terms of Service</Link>
            <span className="mx-2 text-[#5A6570]">·</span>
            <Link href="/privacy" className={`${linkCls} inline-flex items-center min-h-[44px]`}>Privacy Policy</Link>
            <span className="mx-2 text-[#5A6570]">·</span>
            <Link href="/support" className={`${linkCls} inline-flex items-center min-h-[44px]`}>Support</Link>
          </footer>
        </article>
      </div>
    </main>
  )
}
