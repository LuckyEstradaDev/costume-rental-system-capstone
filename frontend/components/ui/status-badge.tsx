import {Badge} from "@/components/ui/badge";
import {CircleCheck, CircleDashed, CircleX, Clock3, ScanLine, TriangleAlert} from "lucide-react";
import {formatStatusLabel} from "@/lib/formatters";
import {cn} from "@/lib/utils";

type StatusBadgeProps = {
  status?: string | null;
  type?: "purchase" | "rent";
  label?: string;
  className?: string;
};

const tones = {
  pending: {icon: TriangleAlert, color: "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300"},
  failed: {icon: CircleX, color: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"},
  success: {icon: CircleCheck, color: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"},
  progress: {icon: CircleDashed, color: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"},
  review: {icon: ScanLine, color: "bg-yellow-50 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300"},
  neutral: {icon: Clock3, color: "bg-muted text-muted-foreground"},
  submitted: {icon: Clock3, color: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300"},
};

const statusTones: Partial<Record<string, keyof typeof tones>> = {
  pending: "pending",
  failed: "failed", rejected: "failed", declined: "failed", cancelled: "failed",
  overdue: "failed", forfeited: "failed",
  success: "success", paid: "success", received: "success", returned: "success",
  verified: "success", exchanged: "success", completed: "success",
  active: "progress", "in progress": "progress", held: "progress",
  ready: "review", "in review": "review",
  submitted: "submitted", requested: "submitted", reserved: "submitted",
  approved: "submitted", refunded: "submitted",
};

export function StatusBadge({status, type, label, className}: StatusBadgeProps) {
  const normalized = status?.trim().toLowerCase().replace(/[_-]+/g, " ") ?? "";
  const tone = Object.hasOwn(statusTones, normalized) ? statusTones[normalized] : undefined;
  const {icon: Icon, color} = tones[tone ?? "neutral"];

  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 min-w-28 justify-center gap-1.5 rounded-full border-transparent px-3 font-semibold",
        color,
        className,
      )}
    >
      <Icon aria-hidden="true" strokeWidth={2} />
      {label ?? formatStatusLabel(normalized, type)}
    </Badge>
  );
}
