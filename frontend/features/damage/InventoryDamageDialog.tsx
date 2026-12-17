"use client";
import {FileUpload} from "@/components/FileUpload";

import {useState, type FormEvent} from "react";
import Image from "next/image";
import {ArrowDownUp} from "lucide-react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {api} from "@/lib/axios";
import {AdminSelectionCards, type AdminSelectionOption} from "@/features/admin-dashboard/components/AdminSelectionCards";
import type {IOutfit} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import {getOutfitBranchLabel} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {emptyOutfitFilters, matchesOutfitFilters, outfitFilterGroups} from "@/features/admin-dashboard/inventory-tab/components/InventoryFilters";
import {OutfitFilterBar} from "@/features/reusable/OutfitFilterBar";
import {DamageCaseDetails} from "./DamageCases";
import {damageError, refreshDamage, uploadDamagePhotos, type DamageCase} from "./damageApi";

const outfitSortOptions = [
  {value: "name-asc", label: "Name A–Z"},
  {value: "name-desc", label: "Name Z–A"},
  {value: "stock-desc", label: "Most available"},
  {value: "stock-asc", label: "Fewest available"},
] as const;

function availableStock(outfit: IOutfit) {
  return outfit.variants.flatMap(({sizes}) => sizes).reduce((total, size) => total + size.stock, 0);
}

function ReportSelection({label, value, options, onChange, placeholder}: {
  label: string;
  value: string;
  options: AdminSelectionOption[];
  onChange: (value: string) => void;
  placeholder: string;
}) {
  if (!options.length) return <p className="text-sm text-muted-foreground">{placeholder}</p>;
  if (options.length <= 4) {
    return <AdminSelectionCards required label={label} value={value} options={options} onChange={onChange} />;
  }
  return <label className="grid gap-1">{label}
    <select required className="h-10 w-full rounded-md border border-input bg-background px-3"
      value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

export function InventoryDamageDialog({outfit: initialOutfit, outfits = [], open, onOpenChange}: {
  outfit?: IOutfit;
  outfits?: IOutfit[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const [outfitId, setOutfitId] = useState("");
  const [outfitSearch, setOutfitSearch] = useState("");
  const [outfitSort, setOutfitSort] = useState<(typeof outfitSortOptions)[number]["value"]>("name-asc");
  const [outfitFilters, setOutfitFilters] = useState(emptyOutfitFilters);
  const outfit = initialOutfit ?? outfits.find((entry) => entry._id === outfitId);
  const reportOnly = !initialOutfit;
  const search = outfitSearch.trim().toLowerCase();
  const hasFilters = Object.values(outfitFilters).some(Boolean);
  const visibleOutfits = outfits.filter((entry) => {
    const {name, referenceID, category, branch} = entry;
    return entry._id && `${name} ${referenceID ?? ""} ${category} ${getOutfitBranchLabel(branch)}`.toLowerCase().includes(search) &&
      matchesOutfitFilters(entry, outfitFilters);
  }).sort((left, right) => {
    const byName = left.name.localeCompare(right.name);
    if (outfitSort === "name-desc") return -byName;
    if (outfitSort === "stock-desc") return availableStock(right) - availableStock(left) || byName;
    if (outfitSort === "stock-asc") return availableStock(left) - availableStock(right) || byName;
    return byName;
  });
  const [reporting, setReporting] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [size, setSize] = useState("");
  const [copySource, setCopySource] = useState("available");
  const [reservation, setReservation] = useState("");
  const [area, setArea] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const variant = outfit?.variants.find((entry) => entry._id === variantId);
  const colors = outfit?.variants.flatMap(({_id, color}) => _id ? [{value: _id, label: color}] : []) ?? [];
  const sizes = variant?.sizes.map(({size, stock}) => ({value: size, label: `${size} (${stock} available)`})) ?? [];
  const cases = useQuery({
    queryKey: ["damage", "inventory", initialOutfit?._id],
    queryFn: async () => (await api.get<{cases: DamageCase[]}>(`/api/damage/outfits/${initialOutfit?._id}/cases`)).data.cases,
    enabled: open && Boolean(initialOutfit?._id),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!outfit?._id) throw new Error("Choose an outfit.");
      const photos = await uploadDamagePhotos(files);
      await api.post("/api/damage/inventory", {
        requestId, outfitId: outfit._id, variantId, size, copySource, reservation, area, description, photos,
      });
    },
    onSuccess: () => {
      if (reportOnly) onOpenChange(false);
      setReporting(false);
      setVariantId("");
      setSize("");
      setCopySource("available");
      setReservation("");
      setArea("");
      setDescription("");
      setFiles([]);
    },
    onSettled: () => refreshDamage(client),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (files.length && !save.isPending && variant && sizes.some((entry) => entry.value === size)) save.mutate();
  };
  const selectOutfit = (id: string) => {
    setOutfitId(id);
    setVariantId("");
    setSize("");
    setCopySource("available");
    setReservation("");
    setArea("");
    setDescription("");
    setFiles([]);
    setRequestId(id ? crypto.randomUUID() : "");
    save.reset();
  };

  return <Dialog open={open} onOpenChange={(value) => {if (!save.isPending) onOpenChange(value);}}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{initialOutfit ? `Damage reports for ${initialOutfit.name}` : "Report outfit damage"}</DialogTitle>
        <DialogDescription>Inventory inspection reports carry no customer penalty.</DialogDescription>
      </DialogHeader>
      {reportOnly && (outfit ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
        <div>
          <p className="font-semibold">{outfit.name}</p>
          {outfit.referenceID && <p className="text-sm text-muted-foreground">{outfit.referenceID}</p>}
        </div>
        <Button type="button" variant="outline" disabled={save.isPending} onClick={() => selectOutfit("")}>
          Change outfit
        </Button>
      </div> : <div className="space-y-3">
        <OutfitFilterBar search={outfitSearch} onSearchChange={setOutfitSearch}
          groups={outfitFilterGroups(outfits, outfitFilters, (update) => setOutfitFilters((current) => ({...current, ...update})))}
          onReset={() => setOutfitFilters(emptyOutfitFilters)}
          sort={<DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="h-10 rounded-md"><ArrowDownUp /> Sort</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {outfitSortOptions.map(({value, label}) => (
                <DropdownMenuItem key={value} onSelect={() => setOutfitSort(value)}>
                  {label}{outfitSort === value && <span className="ml-auto" aria-label="Selected">✓</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>}
        />
        {visibleOutfits.length === 0 ? <p role="status" className="text-sm text-muted-foreground">
          {search || hasFilters ? "No outfits match your search and filters." : "No outfits are available to report."}
        </p> : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {visibleOutfits.map(({_id, name, referenceID, imageURL, category, branch, variants}) => {
            if (!_id) return null;
            const colors = [...new Set(variants.map(({color}) => color))];
            const sizes = variants.flatMap((variant) => variant.sizes);
            const sizeNames = [...new Set(sizes.map(({size}) => size))];
            const stock = sizes.reduce((total, size) => total + size.stock, 0);
            return <li key={_id} className="min-w-0">
            <Button type="button" variant="outline" onClick={() => selectOutfit(_id)}
              className="h-full w-full flex-col items-stretch justify-start gap-0 overflow-hidden whitespace-normal p-0 text-left">
              <span className="relative block aspect-[4/3] bg-muted">
                <Image src={typeof imageURL === "string" && imageURL ? imageURL : "/assets/images/landing-page/suit.jpg"}
                  alt="" fill sizes="(max-width: 640px) 45vw, 200px" className="object-cover" />
              </span>
              <span className="grid gap-1 p-3">
                <span className="break-words font-semibold">{name}</span>
                {referenceID && <span className="break-all text-xs text-muted-foreground">{referenceID}</span>}
                <span className="text-xs text-muted-foreground">{[category, getOutfitBranchLabel(branch)].filter(Boolean).join(" · ")}</span>
                {colors.length > 0 && <span className="text-xs text-muted-foreground">Colors: {colors.join(", ")}</span>}
                {sizeNames.length > 0 && <span className="text-xs text-muted-foreground">Sizes: {sizeNames.join(", ")}</span>}
                <span className="text-xs font-medium">{stock} available</span>
              </span>
            </Button>
            </li>;
          })}
        </ul>}
      </div>)}
      {outfit && (reporting || reportOnly) && <form onSubmit={submit} className="space-y-3">
        <fieldset disabled={save.isPending} className="space-y-3">
          <ReportSelection label="Color" value={variantId} options={colors} placeholder="Choose a color"
            onChange={(value) => {setVariantId(value); setSize("");}} />
          <ReportSelection label="Size" value={size} options={sizes} placeholder={variant ? "No sizes for this color." : "Choose a color to see its sizes."}
            onChange={setSize} />
          <AdminSelectionCards label="Copy inspected" value={copySource} onChange={setCopySource}
            options={[{value: "available", label: "Available copy"}, {value: "reserved", label: "Reserved copy"}]} />
          {copySource === "reserved" && <label className="grid gap-1">Reservation or order reference
            <Input required value={reservation} onChange={(event) => setReservation(event.target.value)} />
          </label>}
          <label className="grid gap-1">Affected area
            <Input required maxLength={160} value={area} onChange={(event) => setArea(event.target.value)} />
          </label>
          <label className="grid gap-1">Damage description
            <Textarea required maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <div className="grid min-w-0 gap-1">Damage photos
            <FileUpload multiple label="Damage photos" maxMB={5} disabled={save.isPending} files={files}
              onChange={(next) => setFiles((current) => [...current, ...next])}
              onRemove={(index) => setFiles((current) => current.filter((_, i) => i !== index))} />
          </div>
        </fieldset>
        {save.isError && <p role="alert" className="text-destructive">{damageError(save.error)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={save.isPending}
            onClick={() => reportOnly ? onOpenChange(false) : setReporting(false)}>Cancel</Button>
          <Button type="submit" disabled={save.isPending || !variant || !size || !files.length}>{save.isPending ? "Filing report…" : "File damage report"}</Button>
        </div>
      </form>}
      {!reportOnly && !reporting && <div>
        <Button type="button" onClick={() => {
          save.reset();
          setRequestId(crypto.randomUUID());
          setReporting(true);
        }}>Report damage</Button>
      </div>}
      {cases.isLoading && <p role="status">Loading damage cases…</p>}
      {cases.isError && <p role="alert" className="text-destructive">Unable to load damage cases.</p>}
      {!reportOnly && !cases.isLoading && !cases.data?.length && !cases.isError &&
        <p className="text-muted-foreground">No damage cases recorded.</p>}
      {!!cases.data?.length && <div className="divide-y divide-border [&>article]:py-4 [&>article:first-child]:pt-0 [&>article:last-child]:pb-0">
        {cases.data.map((entry) => <DamageCaseDetails key={entry.id} entry={entry} staff />)}
      </div>}
    </DialogContent>
  </Dialog>;
}
