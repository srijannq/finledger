import {
  Award,
  Briefcase,
  Car,
  CircleEllipsis,
  Coffee,
  CreditCard,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Plane,
  PlusCircle,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  TrendingUp,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  Utensils,
  ShoppingBag,
  Home,
  Car,
  Zap,
  Tag,
  HeartPulse,
  Film,
  TrendingUp,
  CircleEllipsis,
  Briefcase,
  Laptop,
  Landmark,
  Award,
  RotateCcw,
  PlusCircle,
  Coffee,
  CreditCard,
  Gift,
  GraduationCap,
  Plane,
  ShieldCheck,
  Smartphone,
};

export const CATEGORY_ICON_NAMES = Object.keys(CATEGORY_ICON_MAP);

export const CATEGORY_COLOR_SWATCHES = [
  "#10B981",
  "#22C55E",
  "#14B8A6",
  "#06B6D4",
  "#3B82F6",
  "#8B5CF6",
  "#A855F7",
  "#EC4899",
  "#F43F5E",
  "#EF4444",
  "#F97316",
  "#F59E0B",
  "#84CC16",
  "#64748B",
];

export function CategoryIcon({
  name,
  className = "w-4 h-4",
  color,
}: {
  name: string;
  className?: string;
  color?: string;
}) {
  const Icon = CATEGORY_ICON_MAP[name] ?? Tag;
  return <Icon className={className} style={color ? { color } : undefined} aria-hidden="true" />;
}
