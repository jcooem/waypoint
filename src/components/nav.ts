import { BarChart3, Presentation, Compass, Target, ListTree, GanttChartSquare, CalendarRange, Lightbulb, StickyNote, Scale, Users, Settings } from "lucide-react";

export const NAV = [
  {
    group: "Report",
    items: [
      { to: "/", label: "Board summary", icon: BarChart3, key: "g b" },
      { to: "/board-update", label: "Board update", icon: Presentation, key: "g u" },
      { to: "/strategy", label: "Strategy", icon: Compass, key: "g s" },
    ],
  },
  {
    group: "Plan",
    items: [
      { to: "/goals", label: "Goals & OKRs", icon: Target, key: "g o" },
      { to: "/initiatives", label: "Initiatives", icon: ListTree, key: "g i" },
      { to: "/roadmap", label: "Roadmap", icon: CalendarRange, key: "g r" },
      { to: "/gantt", label: "Gantt", icon: GanttChartSquare, key: "g g" },
    ],
  },
  {
    group: "Decide",
    items: [
      { to: "/ideas", label: "Ideas", icon: Lightbulb, key: "g d" },
      { to: "/brainstorm", label: "Brainstorm", icon: StickyNote, key: "g w" },
      { to: "/prioritize", label: "Prioritize", icon: Scale, key: "g p" },
    ],
  },
  {
    group: "Run",
    items: [{ to: "/resources", label: "Resources", icon: Users, key: "g c" }],
  },
];

export const SETTINGS_NAV = { to: "/settings", label: "Settings", icon: Settings };
