import type { EntryType } from "../shared/types.ts";

export interface DefaultCategorySeed {
  id: string;
  name: string;
  type: EntryType;
  color: string;
  icon: string;
  sortOrder: number;
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  // Expense categories
  { id: "cat_exp_food", name: "Food & Dining", type: "expense", color: "#F97316", icon: "Utensils", sortOrder: 1 },
  { id: "cat_exp_groceries", name: "Groceries", type: "expense", color: "#84CC16", icon: "ShoppingBag", sortOrder: 2 },
  { id: "cat_exp_rent", name: "Rent & Housing", type: "expense", color: "#3B82F6", icon: "Home", sortOrder: 3 },
  { id: "cat_exp_transport", name: "Transport", type: "expense", color: "#06B6D4", icon: "Car", sortOrder: 4 },
  { id: "cat_exp_utilities", name: "Bills & Utilities", type: "expense", color: "#A855F7", icon: "Zap", sortOrder: 5 },
  { id: "cat_exp_shopping", name: "Shopping", type: "expense", color: "#EC4899", icon: "Tag", sortOrder: 6 },
  { id: "cat_exp_health", name: "Health", type: "expense", color: "#EF4444", icon: "HeartPulse", sortOrder: 7 },
  { id: "cat_exp_entertainment", name: "Entertainment", type: "expense", color: "#8B5CF6", icon: "Film", sortOrder: 8 },
  { id: "cat_exp_invest", name: "Investments & SIP", type: "expense", color: "#14B8A6", icon: "TrendingUp", sortOrder: 9 },
  { id: "cat_exp_other", name: "Other Expense", type: "expense", color: "#64748B", icon: "CircleEllipsis", sortOrder: 10 },
  // Income categories
  { id: "cat_inc_salary", name: "Salary", type: "income", color: "#10B981", icon: "Briefcase", sortOrder: 1 },
  { id: "cat_inc_freelance", name: "Freelance", type: "income", color: "#22C55E", icon: "Laptop", sortOrder: 2 },
  { id: "cat_inc_dividends", name: "Dividends & Interest", type: "income", color: "#06B6D4", icon: "Landmark", sortOrder: 3 },
  { id: "cat_inc_bonus", name: "Bonus", type: "income", color: "#EAB308", icon: "Award", sortOrder: 4 },
  { id: "cat_inc_refunds", name: "Refunds", type: "income", color: "#38BDF8", icon: "RotateCcw", sortOrder: 5 },
  { id: "cat_inc_other", name: "Other Income", type: "income", color: "#94A3B8", icon: "PlusCircle", sortOrder: 6 },
];
