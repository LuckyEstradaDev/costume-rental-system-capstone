"use client";
import {FileUpload} from "@/components/FileUpload";

import {useState, type FormEvent} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {api} from "@/lib/axios";
import {AdminSelectionCards, type AdminSelectionOption} from "@/features/admin-dashboard/components/AdminSelectionCards";
import type {IOutfit} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import {DamageCaseDetails} from "./DamageCases";
import {damageError, refreshDamage, uploadDamagePhotos, type DamageCase} from "./damageApi";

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

export function InventoryDamageDialog({outfit, open, onOpenChange}: {
  outfit: IOutfit;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [size, setSize] = useState("");
  const [copySource, setCopySource] = useState("available");
  const [reservation, setReservation] = useState("");
  const [area, setArea] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const variant = outfit.variants.find((entry) => entry._id === variantId);
  const colors = outfit.variants.flatMap(({_id, color}) => _id ? [{value: _id, label: color}] : []);
  const sizes = variant?.sizes.map(({size, stock}) => ({value: size, label: `${size} (${stock} available)`})) ?? [];
  const cases = useQuery({
    queryKey: ["damage", "inventory", outfit._id],
    queryFn: async () => (await api.get<{cases: DamageCase[]}>(`/api/damage/outfits/${outfit._id}/cases`)).data.cases,
    enabled: open && Boolean(outfit._id),
  });
  const save = useMutation({
    mutationFn: async () => {
      const photos = await uploadDamagePhotos(files);
      await api.post("/api/damage/inventory", {
        requestId, outfitId: outfit._id, variantId, size, copySource, reservation, area, description, photos,
      });
    },
    onSuccess: () => {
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

  return <Dialog open={open} onOpenChange={(value) => {if (!save.isPending) onOpenChange(value);}}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Damage reports for {outfit.name}</DialogTitle>
        <DialogDescription>Report or review damaged copies under {outfit.referenceID ?? "this outfit"}. Inventory inspection reports carry no customer penalty.</DialogDescription>
      </DialogHeader>
      {reporting ? <form onSubmit={submit} className="space-y-3 border-b border-border pb-4">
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
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setReporting(false)}>Cancel</Button>
          <Button type="submit" disabled={save.isPending || !variant || !size || !files.length}>{save.isPending ? "Filing report…" : "File damage report"}</Button>
        </div>
      </form> : <div>
        <Button type="button" onClick={() => {
          save.reset();
          setRequestId(crypto.randomUUID());
          setReporting(true);
        }}>Report damage</Button>
      </div>}
      {cases.isLoading && <p role="status">Loading damage cases…</p>}
      {cases.isError && <p role="alert" className="text-destructive">Unable to load damage cases.</p>}
      {!cases.isLoading && !cases.data?.length && !cases.isError && <p className="text-muted-foreground">No damage cases recorded.</p>}
      {!!cases.data?.length && <div className="divide-y divide-border [&>article]:py-4 [&>article:first-child]:pt-0 [&>article:last-child]:pb-0">
        {cases.data.map((entry) => <DamageCaseDetails key={entry.id} entry={entry} staff />)}
      </div>}
    </DialogContent>
  </Dialog>;
}
