"use client";

import {Input} from "@/components/ui/input";
import {SingleFilterGroup} from "@/features/reusable/FilterCheckboxGroup";
import type {IPackage} from "@/features/admin-dashboard/packages/types/IPackage";
import {getOutfitBranchLabel} from "../constants/constants";
import type {IOutfit} from "../types/IOutfit";
import type {DamageInventoryFilters} from "@/features/damage/damageApi";
import {damageConditionPresentation, damageSourceLabels} from "@/features/damage/DamageStatusBadges";
import type {OutfitFilterGroup} from "@/features/reusable/OutfitFilterBar";

const emptyPrices = {purchaseMin: "", purchaseMax: "", rentalMin: "", rentalMax: ""};
type PriceFilters = typeof emptyPrices;

export const emptyOutfitFilters = {...emptyPrices, category: "", color: "", size: "", branch: ""};
type OutfitFilters = typeof emptyOutfitFilters;
export const emptyPackageFilters = {...emptyPrices, mode: ""};
type PackageFilters = typeof emptyPackageFilters;
export const emptyDamageFilters: DamageInventoryFilters = {condition: "", source: "", payment: ""};

function matchesPrice(price: string | number | undefined, min: string, max: string) {
  if (!min && !max) return true;
  const amount = Number(price);
  return Number.isFinite(amount) && amount > 0 &&
    (!min || amount >= Number(min)) && (!max || amount <= Number(max));
}

export function matchesOutfitFilters(outfit: IOutfit, filters: OutfitFilters) {
  return (!filters.category || outfit.category === filters.category) &&
    ((!filters.color && !filters.size) || outfit.variants.some(({color, sizes}) =>
      (!filters.color || color === filters.color) && (!filters.size || sizes.some(({size}) => size === filters.size)))) &&
    (!filters.branch || outfit.branch === filters.branch) &&
    matchesPrice(outfit.price, filters.purchaseMin, filters.purchaseMax) &&
    matchesPrice(outfit.rentalPrice, filters.rentalMin, filters.rentalMax);
}

export function matchesPackageFilters(item: IPackage, filters: PackageFilters) {
  return (!filters.mode || item.mode === filters.mode) &&
    matchesPrice(item.purchaseTotal, filters.purchaseMin, filters.purchaseMax) &&
    matchesPrice(item.rentalTotal, filters.rentalMin, filters.rentalMax);
}

function listOptions(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
    .map((value) => ({value, label: value}));
}

export function outfitFilterGroups(outfits: IOutfit[], filters: OutfitFilters,
  onChange: (update: Partial<OutfitFilters>) => void,
): OutfitFilterGroup[] {
  const groups = [
    {key: "category", label: "Category", options: listOptions(outfits.map(({category}) => category))},
    {key: "color", label: "Color", options: listOptions(outfits.flatMap(({variants}) => variants.map(({color}) => color)))},
    {key: "size", label: "Size", options: listOptions(outfits.flatMap(({variants}) =>
      variants.flatMap(({sizes}) => sizes.map(({size}) => size))))},
    {key: "branch", label: "Branch", options: listOptions(outfits.map(({branch}) => branch ?? ""))
      .map(({value}) => ({value, label: getOutfitBranchLabel(value === "main" || value === "stadium" ? value : null) ?? value}))},
  ] as const;
  return groups.map(({key, label, options}) => ({
    label, options, selected: filters[key] ? [filters[key]] : [],
    onChange: ([value]) => onChange({[key]: value ?? ""}),
  }));
}

function FilterField<T extends string>({label, options, value, onChange}: {
  label: string;
  options: readonly {value: T; label: string}[];
  value: T | "";
  onChange: (value: T | "") => void;
}) {
  if (!options.length && !value) return null;
  return <SingleFilterGroup label={label} options={options} value={value} emptyValue="" onValueChange={onChange} />;
}

function PriceRange({label, min, max, onMinChange, onMaxChange}: {
  label: string;
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
}) {
  const reversed = Boolean(min && max && Number(min) > Number(max));
  return <fieldset>
    <legend className="mb-2 text-sm font-medium">{label} (PHP)</legend>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs text-muted-foreground">Minimum
        <Input aria-invalid={reversed} type="number" min="0" step="0.01" value={min} onChange={(event) => onMinChange(event.target.value)} />
      </label>
      <label className="text-xs text-muted-foreground">Maximum
        <Input aria-invalid={reversed} type="number" min="0" step="0.01" value={max} onChange={(event) => onMaxChange(event.target.value)} />
      </label>
    </div>
    {reversed && <p role="alert" className="mt-1 text-xs text-destructive">Minimum must be at or below maximum.</p>}
  </fieldset>;
}

export function PriceFiltersFields({filters, onChange}: {
  filters: PriceFilters;
  onChange: (update: Partial<PriceFilters>) => void;
}) {
  return <>
    <PriceRange label="Purchase price" min={filters.purchaseMin} max={filters.purchaseMax}
      onMinChange={(purchaseMin) => onChange({purchaseMin})} onMaxChange={(purchaseMax) => onChange({purchaseMax})} />
    <PriceRange label="Rental price" min={filters.rentalMin} max={filters.rentalMax}
      onMinChange={(rentalMin) => onChange({rentalMin})} onMaxChange={(rentalMax) => onChange({rentalMax})} />
  </>;
}

const packageModes = [
  {value: "rental", label: "Rental"},
  {value: "purchase", label: "Purchase"},
  {value: "both", label: "Rental and purchase"},
];

export function PackageFilterFields({filters, onChange}: {
  filters: PackageFilters;
  onChange: (update: Partial<PackageFilters>) => void;
}) {
  return <>
    <FilterField label="Package type" options={packageModes} value={filters.mode} onChange={(mode) => onChange({mode})} />
    <PriceFiltersFields filters={filters} onChange={onChange} />
  </>;
}

const conditions = Object.keys(damageConditionPresentation).filter(
  (value): value is keyof typeof damageConditionPresentation => Object.hasOwn(damageConditionPresentation, value),
).map((value) => ({value, label: damageConditionPresentation[value].label}));

const damageSources = [
  {value: "rental-return", label: damageSourceLabels["rental-return"]},
  {value: "purchase-exchange", label: damageSourceLabels["purchase-exchange"]},
  {value: "inventory", label: damageSourceLabels.inventory},
] as const;

const paymentStatuses = [
  {value: "no-penalty", label: "No penalty"},
  {value: "pending", label: "Penalty pending"},
  {value: "due", label: "Payment due"},
  {value: "settled", label: "Settled"},
] as const;

export function DamageFilterFields({filters, onChange}: {
  filters: DamageInventoryFilters;
  onChange: (update: Partial<DamageInventoryFilters>) => void;
}) {
  return <>
    <FilterField label="Garment status" options={conditions} value={filters.condition} onChange={(condition) => onChange({condition})} />
    <FilterField label="Damage source" options={damageSources} value={filters.source} onChange={(source) => onChange({source})} />
    <FilterField label="Payment status" options={paymentStatuses} value={filters.payment} onChange={(payment) => onChange({payment})} />
  </>;
}
