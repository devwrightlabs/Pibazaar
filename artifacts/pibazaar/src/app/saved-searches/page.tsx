import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/store/useStore'
import { Bell, Search, Trash2, Plus } from 'lucide-react'
import { marketplaceFeaturesApi } from '@/lib/api/client'
import type { SavedSearch } from '@/lib/api/types'
import {
  PhoneScreen,
  EmptyStateCard,
  SkeletonList,
  ErrorStateCard,
  SuccessToast,
} from '@/components/mobile/PhonePrimitives'
import { formatPi } from '@/lib/formatPi'

export default function SavedSearchesPage() {
  const { isAuthenticated } = useStore()
  const [items, setItems] = useState<SavedSearch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [maxPricePi, setMaxPricePi] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const flashToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2600)
  }

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setItems([])
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.listSavedSearches()
      setItems(res.savedSearches)
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401) {
        setItems([])
        setError(null)
      } else {
        setError("Couldn't load saved searches. Check your connection. Your alerts are safe.")
      }
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!query.trim() && !category.trim() && !maxPricePi.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await marketplaceFeaturesApi.createSavedSearch({
        query: query.trim() || undefined,
        category: category.trim() || undefined,
        maxPricePi: maxPricePi ? Number(maxPricePi) : undefined,
        notifyEnabled: true,
      })
      setItems((prev) => [res.savedSearch, ...prev])
      setQuery('')
      setCategory('')
      setMaxPricePi('')
      setShowForm(false)
      flashToast('Search saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in with Pi to save search alerts.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(id: string) {
    try {
      await marketplaceFeaturesApi.deleteSavedSearch(id)
      setItems((prev) => prev.filter((item) => item.id !== id))
      flashToast('Alert removed')
    } catch {
      setError("Couldn't remove that alert. Check your connection and try again.")
    }
  }

  return (
    <PhoneScreen
      title="Saved Searches"
      subtitle="Price-drop and new-listing alerts"
      backHref="/marketplace"
      rightSlot={
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1 h-11 min-h-[44px] px-3.5 rounded-full bg-[#F5EDE0] text-[#182026] text-[13px] font-semibold active:scale-95 transition"
        >
          <Plus className="w-4 h-4 text-[#0F6B73]" />
          New
        </button>
      }
    >
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-2xl bg-[#F5EDE0] space-y-3"
        >
          <h2 className="text-[16px] font-semibold font-heading text-[#182026]">
            Create price-drop alert
          </h2>
          <div className="space-y-2">
            <label className="block text-[13px] font-medium text-[#5A6570]">
              Keyword
              <input
                type="text"
                placeholder="e.g. Pi Node, Hoodie, Hardware"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px] focus:outline-none focus:border-[#0F6B73]"
              />
            </label>
            <label className="block text-[13px] font-medium text-[#5A6570]">
              Category (optional)
              <input
                type="text"
                placeholder="Electronics, Apparel, Digital"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px] focus:outline-none focus:border-[#0F6B73]"
              />
            </label>
            <label className="block text-[13px] font-medium text-[#5A6570]">
              Max price in Pi (optional)
              <input
                type="number"
                step="0.0001"
                min="0"
                placeholder="50"
                value={maxPricePi}
                onChange={(e) => setMaxPricePi(e.target.value)}
                className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#182026]/12 text-[#182026] text-[15px] focus:outline-none focus:border-[#0F6B73]"
              />
            </label>
          </div>
          <div className="flex items-center justify-between pt-2 gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[14px] font-medium text-[#5A6570] px-3 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 h-12 rounded-full bg-[#0F6B73] hover:bg-[#0B555C] disabled:opacity-50 text-[#FFFFFF] text-[15px] font-semibold transition"
            >
              {submitting ? 'Saving...' : 'Save search alert'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonList rows={4} />
      ) : error ? (
        <ErrorStateCard
          title="Couldn't load saved searches"
          description={error}
          onRetry={load}
        />
      ) : items.length === 0 ? (
        <EmptyStateCard
          icon={<Bell className="w-7 h-7" />}
          title="No saved searches yet"
          description="Save a keyword or category and we'll alert you the moment prices drop."
          ctaLabel="Create an alert"
          onCta={() => setShowForm(true)}
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#F5EDE0]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#FFFFFF] text-[#0F6B73] flex items-center justify-center shrink-0">
                  <Search className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[#182026] truncate">
                    {item.query || item.category || 'Any listing'}
                  </p>
                  <p className="text-[13px] text-[#5A6570] truncate">
                    {item.category ? item.category : 'All categories'}
                    {item.maxPricePi !== null ? ` · Under ${formatPi(item.maxPricePi)} Pi` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(item.id)}
                aria-label="Delete saved search"
                className="w-10 h-10 rounded-full flex items-center justify-center text-[#5A6570] hover:bg-[#FCE8E6] hover:text-[#C62828] transition shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <SuccessToast message={toast} visible={Boolean(toast)} />
    </PhoneScreen>
  )
}
