/**
 * Support — PiBazaar
 *
 * Minimal help/contact page in the same layout as the Terms page.
 * Served at /support and /help.
 */

import { Link } from 'wouter'

// Support address already published in the app (Settings → Delete Account).
export const SUPPORT_EMAIL = 'support@pibazaar.app'

export default function SupportPage() {
  return (
    <main className="min-h-screen bg-background px-4 pt-10 pb-32">
      <article className="mx-auto w-full max-w-2xl space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold font-heading text-foreground">Support</h1>
          <p className="text-sm text-muted-foreground">Help with orders, refunds, and your account</p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-muted-foreground">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">Contact us</h2>
            <p>
              Email our support team at{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary hover:underline">
                {SUPPORT_EMAIL}
              </a>
              . Please include your Pi username, the order or listing involved, and a
              short description of the problem.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">Problem with an order or refund</h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open <Link href="/orders" className="text-primary hover:underline">My Orders</Link> and select the order.</li>
              <li>Message the seller from the order chat to try to resolve the issue.</li>
              <li>
                If it is not resolved, open a dispute from the order page before
                confirming receipt. The order is marked as disputed while the issue is
                reviewed.
              </li>
              <li>
                If you still need help, email{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary hover:underline">
                  {SUPPORT_EMAIL}
                </a>{' '}
                with the order details.
              </li>
            </ol>
            <p>
              See the{' '}
              <Link href="/terms" className="text-primary hover:underline">refund rule in our Terms of Service</Link>{' '}
              for when a buyer is entitled to a refund.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">Sign-in problems</h2>
            <p>
              Pi sign-in only works inside the Pi Browser app. If "Login with Pi" does
              not complete, open PiBazaar inside the Pi Browser and try again.
            </p>
          </section>
        </div>

        <footer className="border-t border-border pt-4 text-sm">
          <Link href="/terms" className="text-primary hover:underline">
            Terms of Service
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/privacy" className="text-primary hover:underline">
            Privacy Policy
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/refund" className="text-primary hover:underline">
            Refund Policy
          </Link>
          <span className="mx-2 text-muted-foreground">·</span>
          <Link href="/" className="text-primary hover:underline">
            Back to PiBazaar
          </Link>
        </footer>
      </article>
    </main>
  )
}
