"use client";

import {useState, type ReactNode} from "react";
import {SlidersHorizontal} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {FilterPopoverContent, Popover, PopoverTrigger} from "@/components/ui/popover";
import {AdminSearchInput} from "@/features/admin-dashboard/components/AdminSearchInput";

export type OutfitFilterGroup = {
  label: string;
  options: {value: string; label: string}[];
  selected: string[];
  onChange: (selected: string[]) => void;
  multiple?: boolean;
};

export function OutfitFilterBar({search, onSearchChange, placeholder = "Search outfits", groups, onReset, advanced, extraCount = 0, sort}: {
  search: string;
  onSearchChange: (value: string) => void;
  placeholder?: string;
  groups: OutfitFilterGroup[];
  onReset: () => void;
  advanced?: ReactNode;
  extraCount?: number;
  sort?: ReactNode;
}) {
  const count = groups.reduce((total, group) => total + group.selected.length, extraCount);
  return <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
      <AdminSearchInput type="search" aria-label={placeholder} value={search} onValueChange={onSearchChange}
        wrapperClassName="min-w-32 sm:w-64 sm:flex-none" />
      <div className="flex shrink-0 items-center gap-3">
        {sort}
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="filter" size="sm" className="h-9 gap-2 rounded-full">
              <SlidersHorizontal className="size-3.5" aria-hidden /> Filters
              {count > 0 && <span className="size-1.5 rounded-full bg-accent" aria-label={`${count} active filters`} />}
            </Button>
          </PopoverTrigger>
          <FilterPopoverContent>
            {groups.map((group) => <FilterOptions key={group.label} group={group} />)}
            {advanced}
            {count > 0 && <Button type="button" variant="outline" onClick={onReset}>Clear all filters</Button>}
          </FilterPopoverContent>
        </Popover>
      </div>
  </div>;
}

function FilterOptions({group}: {group: OutfitFilterGroup}) {
  const [query, setQuery] = useState("");
  const options = group.options.filter(({label}) => label.toLowerCase().includes(query.trim().toLowerCase()));
  return <fieldset className="min-w-0 space-y-2">
    <legend className="mb-2 text-sm font-semibold">{group.label}</legend>
    {group.options.length > 5 && <Input type="search" aria-label={`Search ${group.label.toLowerCase()} options`}
      placeholder={`Search ${group.label.toLowerCase()}`} value={query} onChange={(event) => setQuery(event.target.value)} />}
    <div className="space-y-1">
      {options.map(({value, label}) => {
        const checked = group.selected.includes(value);
        return <label key={value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
          <input type="checkbox" checked={checked} className="size-4 accent-primary" onChange={() =>
            group.onChange(checked ? group.selected.filter((item) => item !== value) : group.multiple ? [...group.selected, value] : [value])} />
          {label}
        </label>;
      })}
      {!options.length && <p className="text-sm text-muted-foreground">No options found.</p>}
    </div>
  </fieldset>;
}
