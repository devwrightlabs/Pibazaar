import { Link } from 'wouter'

// Clean 404 page matching design system
export default function NotFound() {
  return (
    <main
      className="min-h-screen flex flex-col items-center justify-center px-4"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <p
        aria-hidden="true"
        className="text-6xl font-bold mb-2"
        style={{ color: 'var(--color-gold)', fontFamily: 'Sora, sans-serif' }}
      >
        404
      </p>
      <h1
        className="text-2xl font-bold mb-3"
        style={{ color: 'var(--color-text, #182026)', fontFamily: 'Sora, sans-serif' }}
      >
        Page not found
      </h1>
      <p className="text-lg mb-8" style={{ color: 'var(--color-subtext)' }}>
        This page doesn&apos;t exist yet.
      </p>
      <Link
        href="/"
        className="px-6 py-3 rounded-2xl font-semibold"
        style={{
          backgroundColor: '#0B555C',
          color: '#FFFFFF',
          fontFamily: 'Sora, sans-serif',
          minHeight: 44,
        }}
      >
        Back to BazaarNet
      </Link>
    </main>
  )
}
