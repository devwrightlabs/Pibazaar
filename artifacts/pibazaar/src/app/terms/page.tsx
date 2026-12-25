/**
 * Terms of Service — BazaarNet
 *
 * Static, self-contained legal page. Linked from the login footer and used as the
 * Terms of Service URL in the Pi Developer Portal app registration.
 */

import { Link } from 'wouter'

const LAST_UPDATED = 'December 18, 2026'

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-background px-4 pt-10 pb-32">
      <article className="mx-auto w-full max-w-2xl space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold font-heading text-foreground">Terms of Service</h1>
          <p className="text-sm text-muted-foreground">Last updated: {LAST_UPDATED}</p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-muted-foreground">
          <p>
            Welcome to BazaarNet, a decentralized peer-to-peer marketplace for the
            Pi Network community. These Terms of Service ("Terms") govern your use
            of the app. By signing in or using BazaarNet, you agree to these Terms.
          </p>

          <Section title="1. Eligibility">
            <p>
              You must have a valid Pi Network account and sign in through Pi to use
              BazaarNet. You are responsible for keeping your account secure and for
              all activity that happens under it.
            </p>
          </Section>

          <Section title="2. The marketplace">
            <p>
              BazaarNet is a platform that connects buyers and sellers. We are not a
              party to transactions between users. Sellers are responsible for the
              accuracy of their listings and for delivering items; buyers are
              responsible for reviewing listings before purchasing.
            </p>
          </Section>

          <Section title="3. Listings and prohibited items">
            <ul className="list-disc space-y-1 pl-5">
              <li>You may only list items you have the right to sell.</li>
              <li>Listings must be accurate and not misleading.</li>
              <li>
                You may not list illegal items, stolen goods, counterfeit products,
                or anything prohibited by applicable law or the Pi Network policies.
              </li>
            </ul>
          </Section>

          <Section title="4. Payments and fees">
            <p>
              Payments are made in Pi through the Pi Network platform. BazaarNet
              charges the following fees:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong>Listing fee:</strong> sellers pay a flat fee of 0.5 Pi to
                publish a listing. The fee is shown on the publish button before you
                pay.
              </li>
              <li>
                <strong>Platform fee:</strong> a 2% platform fee is deducted from the
                seller's payout when the escrow is released. It is not added to the
                buyer's total, so the buyer pays the item price shown at checkout.
              </li>
            </ul>
            <p>
              There are no other BazaarNet fees. You are responsible for any taxes
              that apply to your transactions.
            </p>
          </Section>

          <Section title="5. Transactions and disputes">
            <p>
              Buyers and sellers are expected to communicate honestly and complete
              transactions in good faith. While we may provide tools to help resolve
              disputes, you acknowledge that BazaarNet is not responsible for the
              conduct of other users or the quality of items exchanged.
            </p>
          </Section>

          <Section title="6. Refunds">
            <p id="refund-policy">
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
          </Section>

          <Section title="7. User conduct">
            <ul className="list-disc space-y-1 pl-5">
              <li>Do not harass, defraud, or abuse other users.</li>
              <li>Do not attempt to disrupt or misuse the service.</li>
              <li>Do not use the app for any unlawful purpose.</li>
            </ul>
          </Section>

          <Section title="8. Account suspension">
            <p>
              We may suspend or terminate accounts that violate these Terms, harm
              other users, or misuse the platform.
            </p>
          </Section>

          <Section title="9. Disclaimer of warranties">
            <p>
              BazaarNet is provided "as is" without warranties of any kind. We do not
              guarantee that the service will be uninterrupted, error-free, or that
              items listed will meet your expectations.
            </p>
          </Section>

          <Section title="10. Limitation of liability">
            <p>
              To the maximum extent permitted by law, BazaarNet and its operators are
              not liable for any indirect, incidental, or consequential damages
              arising from your use of the app or transactions with other users.
            </p>
          </Section>

          <Section title="11. Changes to these Terms">
            <p>
              We may update these Terms from time to time. When we do, we will revise
              the "Last updated" date above. Continued use of BazaarNet after changes
              means you accept the updated Terms.
            </p>
          </Section>

          <Section title="12. Contact">
            <p>
              If you have questions about these Terms, refunds, or an order, please
              contact us through our{' '}
              <Link href="/support" className="text-primary hover:underline">
                Support page
              </Link>{' '}
              or by email at{' '}
              <a href="mailto:devwrightlabs@gmail.com" className="text-primary hover:underline">
                devwrightlabs@gmail.com
              </a>
              .
            </p>
          </Section>
        </div>

        <footer className="border-t border-border pt-4 text-sm">
          <Link href="/privacy" className="inline-flex items-center min-h-[44px] text-primary hover:underline">
            Privacy Policy
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/support" className="inline-flex items-center min-h-[44px] text-primary hover:underline">
            Support
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/refund" className="inline-flex items-center min-h-[44px] text-primary hover:underline">
            Refund Policy
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/login" className="inline-flex items-center min-h-[44px] text-primary hover:underline">
            Back to login
          </Link>
        </footer>
      </article>
    </main>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  )
}
