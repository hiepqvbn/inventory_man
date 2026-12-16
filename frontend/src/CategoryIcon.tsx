import {
  Armchair, AudioLines, Bike, Camera, Car, CookingPot, Cpu, Gamepad2, Laptop, Package, Smartphone, type LucideIcon,
} from 'lucide-react'

const categoryIcons: Record<string, LucideIcon> = {
  Computing: Laptop,
  'Mobile & tablets': Smartphone,
  Photography: Camera,
  Gaming: Gamepad2,
  'Audio & video': AudioLines,
  'Robotics & DIY': Cpu,
  'Home & kitchen': CookingPot,
  Furniture: Armchair,
  Vehicle: Car,
  'Sports & outdoors': Bike,
}

export default function CategoryIcon({ category }: { category: string }) {
  const Icon = Object.hasOwn(categoryIcons, category) ? categoryIcons[category] : Package
  return (
    <span className="item-icon" aria-hidden="true">
      <Icon size={17} strokeWidth={1.65} />
    </span>
  )
}
