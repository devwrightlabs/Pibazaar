

interface CategoryNavProps {
  activeCategory: string
  onSelect: (category: string) => void
}

const CATEGORIES: { value: string; label: string }[] = [
  { value: 'All', label: 'All' },
  { value: 'Physical Goods', label: 'Goods' },
  { value: 'Digital Assets', label: 'Digital' },
  { value: 'Professional Services', label: 'Services' },
  { value: 'Electronics', label: 'Electronics' },
  { value: 'Fashion', label: 'Fashion' },
  { value: 'Home', label: 'Home' },
  { value: 'Vehicles', label: 'Vehicles' },
  { value: 'Sports', label: 'Sports' },
  { value: 'Books', label: 'Books' },
  { value: 'Other', label: 'Other' },
]

export default function CategoryNav({ activeCategory, onSelect }: CategoryNavProps) {
  return (
    <div
      className="scrollbar-hide"
      style={{
        width: '100%',
        maxWidth: '100%',
        overflowX: 'auto',
        paddingRight: 16,
      }}
    >
      <div style={{ display: 'flex', gap: 8, width: 'max-content', paddingBottom: 4 }}>
        {CATEGORIES.map((category) => {
          const isActive = category.value === activeCategory
          return (
            <button
              key={category.value}
              onClick={() => onSelect(category.value)}
              style={{
                flexShrink: 0,
                whiteSpace: 'nowrap',
                padding: '8px 16px',
                borderRadius: 999,
                fontSize: 14,
                fontWeight: 600,
                backgroundColor: isActive ? 'var(--color-gold)' : 'var(--color-card-bg)',
                color: isActive ? '#FFF8F2' : 'var(--color-text)',
                border: isActive ? 'none' : '1px solid var(--color-border-token)',
              }}
            >
              {category.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
