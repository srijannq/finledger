import type { ReactNode } from "react";
import {
  LayoutDashboard,
  ListOrdered,
  PieChart,
  Plus,
  Repeat,
  Settings,
} from "lucide-react";

export type NavTab = "overview" | "transactions" | "budgets" | "recurring" | "settings";

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onAddEntry: () => void;
  dueRecurringCount: number;
  loading?: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "transactions", label: "Transactions", icon: ListOrdered },
  { id: "budgets", label: "Budgets", icon: PieChart },
  { id: "recurring", label: "Recurring", icon: Repeat },
  { id: "settings", label: "Settings", icon: Settings },
];

export function AppShell({
  activeTab,
  onSelectTab,
  onAddEntry,
  dueRecurringCount,
  loading = false,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-dvh bg-[#080A0D] text-[#F4F6F8] flex flex-col">
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-30 bg-[#080A0D]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-8 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab("overview")}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <img src="/icon.svg" alt="" className="w-7 h-7 rounded-md" />
              <span className="font-display text-xl font-bold tracking-tight text-[#F4F6F8]">
                FinLedger
              </span>
            </button>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className={`btn-transition active:scale-[0.98] relative px-3.5 py-2 rounded-lg text-[15px] font-medium whitespace-nowrap cursor-pointer flex items-center gap-2 ${
                      isActive
                        ? "text-[#F4F6F8] bg-[#161B22]"
                        : "text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22]/50"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.id === "recurring" && dueRecurringCount > 0 && (
                      <span
                        className="w-2 h-2 rounded-full bg-[#F59E0B]"
                        aria-label={`${dueRecurringCount} due`}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <button
            type="button"
            onClick={onAddEntry}
            className="btn-transition shrink-0 rounded-xl bg-[#10B981] hover:bg-[#0EA572] text-[#04140E] font-semibold text-[15px] px-4 py-2 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add entry</span>
          </button>
        </div>

        {/* Hairline Database Progress Bar */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden transition-opacity duration-200 ${
            loading ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="top-loader-bar h-full w-2/5 rounded-full" />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-12">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0F1217]/95 backdrop-blur-md border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`btn-transition active:scale-[0.98] relative flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer ${
                  isActive ? "text-[#10B981]" : "text-[#9BA5B4]"
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {item.id === "recurring" && dueRecurringCount > 0 && (
                    <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#F59E0B]" />
                  )}
                </div>
                <span className="text-[12px] font-medium leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
