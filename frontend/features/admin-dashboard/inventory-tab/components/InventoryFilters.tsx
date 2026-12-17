"use client";

import {useId} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {AdminSelectionCards, type AdminSelectionOption} from "@/features/admin-dashboard/components/AdminSelectionCards";
import type {IPackage} from "@/features/admin-dashboard/packages/types/IPackage";
import {getOutfitBranchLabel} from "../constants/constants";
import type {IOutfit} from "../types/IOutfit";
import type {DamageInventoryFilters} from "@/features/damage/damageApi";
import {damageConditionPresentation, damageSourceLabels} from "@/features/damage/DamageStatusBadges";

const emptyPrices = {purchaseMin: "", purchaseMax: "", rentalMin: "", rentalMax: ""};
type PriceFilters = typeof emptyPrices;

export const emptyOutfitFilters = {...emptyPrices, category: "", color: "", branch: ""};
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
    (!filters.color || outfit.variants?.some(({color}) => color === filters.color)) &&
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

function FilterField<T extends string>({label, options, value, onChange}: {
  label: string;
  options: readonly AdminSelectionOption<T>[];
  value: T | "";
  onChange: (value: T | "") => void;
}) {
  const id = useId();
  if (!options.length && !value) return null;

  return <div className="relative min-w-0 space-y-2">
    {value && <Button type="button" variant="ghost" size="sm" aria-label={`Clear ${label.toLowerCase()} filter`}
      className="absolute right-0 top-0 h-5 px-1 text-xs" onClick={() => onChange("")}>Clear</Button>}
    {options.length <= 4 ? <AdminSelectionCards label={label} options={options} value={value} onChange={onChange} />
      : <>
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        <Select value={value} onValueChange={(next) => {
          const option = options.find(({value}) => value === next);
          if (option) onChange(option.value);
        }}>
          <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Any" /></SelectTrigger>
          <SelectContent>
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </>}
  </div>;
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

function PriceFiltersFields({filters, onChange}: {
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

export function OutfitFilterFields({outfits, filters, onChange}: {
  outfits: IOutfit[];
  filters: OutfitFilters;
  onChange: (update: Partial<OutfitFilters>) => void;
}) {
  const branches = [...new Set(outfits.flatMap(({branch}) => branch ? [branch] : []))]
    .map((value) => ({value, label: getOutfitBranchLabel(value) ?? value}));

  return <>
    <FilterField label="Category" options={listOptions(outfits.map(({category}) => category))}
      value={filters.category} onChange={(category) => onChange({category})} />
    <FilterField label="Color" options={listOptions(outfits.flatMap(({variants}) => (variants ?? []).map(({color}) => color)))}
      value={filters.color} onChange={(color) => onChange({color})} />
    <FilterField label="Branch" options={branches} value={filters.branch} onChange={(branch) => onChange({branch})} />
    <PriceFiltersFields filters={filters} onChange={onChange} />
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
