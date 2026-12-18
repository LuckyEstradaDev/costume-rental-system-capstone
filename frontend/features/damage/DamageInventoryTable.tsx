"use client";

import {useId, useRef, useState} from "react";
import {Eye, Shirt} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {dialogFullscreenContent} from "@/components/ui/dialog-styles";
import {DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {EmptyState} from "@/components/ui/empty-state";
import {Skeleton} from "@/components/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {formatReadableDateTime} from "@/lib/formatters";
import {CardDropdownMenu} from "@/features/admin-dashboard/inventory-tab/components/CardDropdownMenu";
import {DamageCaseDetails} from "./DamageCases";
import {damageSourceLabels, DamageConditionBadge, DamagePaymentBadge} from "./DamageStatusBadges";
import {useDamageInventory, type DamageInventoryFilters} from "./damageApi";

export function DamageInventoryTable({search, filters}: {search: string; filters: DamageInventoryFilters}) {
  const tableId = useId();
  const caseTriggerId = useRef<string | null>(null);
  const [page, goToPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useDamageInventory(search, filters, page);
  const result = query.data;
  const selected = result?.cases.find((entry) => entry.id === selectedId);
  return <section aria-label="Damaged outfits" className="space-y-3">
    {query.isPending ? <Skeleton role="status" aria-label="Loading damage cases" className="h-52 w-full rounded-lg" />
      : query.isError ? <div role="alert" className="flex flex-col items-center gap-3 rounded-lg bg-destructive/10 px-6 py-12">
          <p className="font-semibold text-primary">Unable to load damage cases.</p>
          <Button type="button" variant="outline" loading={query.isFetching} onClick={() => void query.refetch()}>
            Reload damage cases
          </Button>
        </div>
      : !result?.cases.length ? <EmptyState icon={Shirt}
          title={search || Object.values(filters).some(Boolean) ? "No damage cases match these filters." : "No damage cases recorded."} />
      : <>
        <Table gridlines>
          <TableHeader>
            <TableRow>
              <TableHead className="w-px px-2">Case reference</TableHead>
              <TableHead>Outfit</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Garment status</TableHead>
              <TableHead>Payment status</TableHead>
              <TableHead>Date reported</TableHead>
              <TableHead className="w-px text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.cases.map((entry) => <TableRow key={entry.id}>
              <TableCell className="px-2 font-medium whitespace-nowrap">{entry.referenceID}</TableCell>
              <TableCell>
                <p className="font-medium text-primary">{entry.outfitName}</p>
                <p className="text-sm text-muted-foreground">{entry.color} / {entry.size}</p>
              </TableCell>
              <TableCell>{damageSourceLabels[entry.source]}</TableCell>
              <TableCell><DamageConditionBadge condition={entry.condition} /></TableCell>
              <TableCell><DamagePaymentBadge entry={entry} /></TableCell>
              <TableCell>{formatReadableDateTime(entry.createdAt)}</TableCell>
              <TableCell className="text-right">
                <CardDropdownMenu label={`Actions for case ${entry.referenceID}`}
                  triggerId={`${tableId}-${entry.id}`} modal={false}
                  onCloseAutoFocus={(event) => {
                    if (caseTriggerId.current) event.preventDefault();
                  }}>
                  <DropdownMenuItem onSelect={() => {
                    caseTriggerId.current = `${tableId}-${entry.id}`;
                    setSelectedId(entry.id);
                  }}>
                    <Eye aria-hidden /> View case
                  </DropdownMenuItem>
                </CardDropdownMenu>
              </TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
        {result.pageCount > 1 && <nav aria-label="Damage case pages" className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={result.page === 1}
            onClick={() => goToPage(result.page - 1)}>Previous page</Button>
          <span className="text-sm text-muted-foreground">Page {result.page} of {result.pageCount}</span>
          <Button type="button" variant="outline" size="sm" disabled={result.page === result.pageCount}
            onClick={() => goToPage(result.page + 1)}>Next page</Button>
        </nav>}
      </>}

    <Dialog open={Boolean(selected)} onOpenChange={(open) => {if (!open) setSelectedId(null);}}>
      {selected && <DialogContent placement="fullscreen" className={`@container/damage-case ${dialogFullscreenContent}`}
        onCloseAutoFocus={(event) => {
          if (!caseTriggerId.current) return;
          event.preventDefault();
          document.getElementById(caseTriggerId.current)?.focus();
          caseTriggerId.current = null;
        }}>
        <DialogHeader>
          <DialogTitle>Damage case</DialogTitle>
          <DialogDescription>{damageSourceLabels[selected.source]}</DialogDescription>
        </DialogHeader>
        <DamageCaseDetails entry={selected} staff comparePhotos />
      </DialogContent>}
    </Dialog>
  </section>;
}
