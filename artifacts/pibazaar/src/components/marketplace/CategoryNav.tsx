import { motion } from 'framer-motion'
import {
  LayoutGrid,
  Package,
  Download,
  Briefcase,
  Smartphone,
  Shirt,
  Sofa,
  Car,
  Dumbbell,
  BookOpen,
  Shapes,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { MARKETPLACE_CATEGORIES } from '@/lib/categories'

interface CategoryNavProps {
  activeCategory: string
  onSelect: (category: string) => void
}

const ICONS: Record<string, LucideIcon> = {
  All: LayoutGrid,
  'Physical Goods': Package,
  'Digital Assets': Download,
  'Professional Services': Briefcase,
  Electronics: Smartphone,
  Fashion: Shirt,
  Home: Sofa,
  Vehicles: Car,
  Sports: Dumbbell,
  Books: BookOpen,
  Other: Shapes,
}

export default function CategoryNav({ activeCategory, onSelect }: CategoryNavProps) {
  return (
    <div className="category-chip-row overflow-x-auto scrollbar-hide -mx-4 px-4 pb-fade-edge md:overflow-visible" role="tablist" aria-label="Categories">
      <div className="category-chip-track flex gap-2 pb-1 pr-6 md:flex-wrap md:pr-0">
        {MARKETPLACE_CATEGORIES.map((category, i) => {
          const isActive = category === activeCategory
          const Icon = ICONS[category] ?? Shapes
          return (
            <motion.button
              key={category}
              role="tab"
              aria-selected={isActive}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.03 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => onSelect(category)}
              className="pb-chip"
              data-active={isActive ? 'true' : 'false'}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={2.2} />
              {category}
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}
