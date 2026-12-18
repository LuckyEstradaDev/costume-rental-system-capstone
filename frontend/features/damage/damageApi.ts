import {uploadFile} from "@/services/fileUpload";
import {useQuery, type QueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {api} from "@/lib/axios";

export type DamageCase = {
  id: string;
  referenceID: string;
  source: "rental-return" | "purchase-exchange" | "inventory";
  outfitId: string;
  outfitName: string;
  color: string;
  size: string;
  unit?: number;
  area: string;
  description: string;
  beforePhotos: string[];
  existingMarks?: string;
  afterPhotos: string[];
  condition: "processing" | "held" | "repairing" | "repaired" | "retired" | "purchased";
  feeReason?: string;
  feeCents: number;
  purchasePriceCents?: number;
  rentalCreditCents?: number;
  unitKey: string;
  waived?: boolean;
  inspectionId: string;
  inspectionDepositCents?: number;
  depositAppliedCents: number;
  depositReturnedCents: number;
  balanceCents: number;
  paidVia?: "counter" | "paymongo" | "credits";
  onlineState?: "creating" | "open" | "closing" | "closed";
  exchangeId?: string;
  transactionId?: string;
  orderReference?: string;
  filedBy?: string;
  filedByName?: string;
  createdAt: string;
  resolvedAt?: string;
  reservationOutcome?: "substituted" | "missing";
};

export type DamageInventoryFilters = {
  condition: DamageCase["condition"] | "";
  source: DamageCase["source"] | "";
  payment: "no-penalty" | "pending" | "due" | "settled" | "";
};
type DamageInventoryPage = {cases: DamageCase[]; page: number; pageCount: number; total: number};

export function useDamageInventory(search: string, filters: DamageInventoryFilters, page: number) {
  return useQuery({
    queryKey: ["damage", "inventory", "all", search, filters, page],
    queryFn: async () => (await api.get<DamageInventoryPage>("/api/damage/inventory/cases", {
      params: {
        search,
        condition: filters.condition || undefined,
        source: filters.source || undefined,
        payment: filters.payment || undefined,
        page,
      },
    })).data,
    refetchInterval: (query) => query.state.data?.cases.some((entry) => entry.balanceCents > 0) ? 5000 : false,
  });
}

export type GarmentEvidence = {
  itemIndex: number;
  unit: number;
  photos: string[];
  marks?: string;
};

export type InspectionContext = {
  evidence: GarmentEvidence[];
  reservationDamage: {state: "checking" | "missing"; itemIndex: number}[];
  cancellationReason?: string;
  cashDepositCents: number;
  returnPending: boolean;
  depositRevision?: string | null;
  returnDeposits?: {id: string; type: string; description?: string; cashCents: number; originalCents: number}[];
  needsLegacyIdConfirmation?: boolean;
  photographedReplacements: string[];
  exchangeUnits?: Record<string, number[]>;
  depositSettlement?: {cashDepositCents: number; returnedCents: number};
  rentalPenaltyPolicy?: boolean;
  lateReturn?: boolean;
  exchangeRejectsDamage?: boolean;
};

export type RentalPenalty = {
  id: string;
  dueCents: number;
  totalCents: number;
  depositAppliedCents: number;
  depositReturnedCents: number;
  lateFeeCents?: number;
  lateFeeReason?: string;
  handedOverAt?: string;
  paidAt?: string;
  revision?: number;
};

export const damageOrderPath = (id: string) => `/api/damage/orders/${encodeURIComponent(id)}`;
export const damageCasePath = (id: string) => `/api/damage/cases/${encodeURIComponent(id)}`;

export function useInspectionContext(id?: string) {
  return useQuery({
    queryKey: ["damage", "inspection", id],
    queryFn: async () => (await api.get<InspectionContext>(`${damageOrderPath(id ?? "")}/inspection`)).data,
    enabled: Boolean(id),
  });
}

export function damageTotals(entries: DamageCase[]) {
  const seen = new Set<string>();
  let total = 0;
  let deposit = 0;
  let returned = 0;
  let due = 0;
  for (const item of entries) {
    total += item.feeCents;
    returned += item.depositReturnedCents;
    if (item.inspectionDepositCents != null) {
      if (seen.has(item.inspectionId)) continue;
      seen.add(item.inspectionId);
    }
    deposit += item.inspectionDepositCents ?? item.depositAppliedCents;
    due += item.balanceCents;
  }
  return {total, deposit, returned, due};
}

type OrderDamage = {
  cases: DamageCase[];
  penalty?: RentalPenalty;
  handover?: {original: string[]; replacements: string[]};
};

export function useOrderDamageDetails(id: string) {
  return useQuery({
    queryKey: ["damage", "order", id],
    queryFn: async () => (await api.get<OrderDamage>(`${damageOrderPath(id)}/cases`)).data,
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const data = query.state.data;
      return (data?.penalty ? data.penalty.dueCents > 0 : data?.cases.some((entry) => entry.balanceCents > 0)) ? 5000 : false;
    },
  });
}

export function useOrderDamage(id: string) {
  const query = useOrderDamageDetails(id);
  return {...query, data: query.data?.cases};
}

export async function uploadDamagePhotos(files: File[], orderId?: string) {
  const photos: string[] = [];
  for (const file of files) {
    const path = orderId ? damageOrderPath(orderId) : "/api/damage";
    photos.push((await uploadFile<{id: string}>(`${path}/photos`, "photo", file)).data.id);
  }
  return photos;
}

export function damageError(error: unknown) {
  return isAxiosError<{message?: string}>(error)
    ? error.response?.data?.message ?? "Unable to save. Try again."
    : error instanceof Error ? error.message : "Unable to save. Try again.";
}

export async function refreshDamage(client: QueryClient) {
  await Promise.all([
    "damage", "admin-order", "admin-orders", "user-order", "user-orders",
    "dashboard-orders", "dashboard-rents", "outfits", "outfit-stats", "payments",
  ].map((key) => client.invalidateQueries({queryKey: [key]})));
}
