"use client";

import {BrowsePriceModeSlider} from "@/features/user-dashboard/browse-tab/components/BrowsePriceModeSlider";
import {EmptyState} from "@/components/ui/empty-state";
import {OutfitCard} from "@/features/user-dashboard/browse-tab/components/OutfitCard";
import {PackageCard} from "@/features/user-dashboard/browse-tab/components/PackageCard";
import {BrowseGridSkeleton} from "@/features/user-dashboard/browse-tab/components/Skeleton";
import {getOutfitArFit} from "@/features/user-dashboard/browse-tab/utils/outfitAr";
import {fetchOutfitsService} from "@/features/admin-dashboard/inventory-tab/services/outfitService";
import {
  type IOutfit,
  type OutfitBranch,
} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import {fetchPackagesService} from "@/features/admin-dashboard/packages/services/PackageService";
import {useState, useMemo, useRef} from "react";
import {Button} from "@/components/ui/button";
import {OutfitFilterBar} from "@/features/reusable/OutfitFilterBar";
import {emptyOutfitFilters, matchesOutfitFilters, outfitFilterGroups} from "@/features/admin-dashboard/inventory-tab/components/InventoryFilters";
import {sortArrayByLatestDate} from "@/lib/helper";
import {
  ArrowUpDown,
  PackageSearch,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CATEGORIES,
  OUTFIT_BRANCHES,
  getOutfitBranchLabel,
} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {AnimatePresence, motion} from "framer-motion";
import {
  fadeInUp,
  scaleIn,
  staggerContainer,
  staggerItem,
} from "@/components/motion";
import {useExchangePicker, matchesExchange} from "@/features/user-dashboard/orders/exchangePicker";
import {useQuery} from "@tanstack/react-query";

const SORT_OPTIONS = [
  {label: "Newest First", value: "newest"},
  {label: "Price: Low to High", value: "price-asc"},
  {label: "Price: High to Low", value: "price-desc"},
  {label: "Name: A to Z", value: "name-asc"},
];

const matchesOutfitCategory = (outfit: IOutfit, category: string) =>
  category === "all" ||
  (outfit.category ?? "").toLowerCase().includes(category.replace(/s$/, "").toLowerCase());

export default function Dashboard() {
  const exchange = useExchangePicker();
  const [selectedMode, setPriceMode] = useState<"rent" | "purchase">("rent");
  const priceMode = exchange ? "purchase" : selectedMode;
  const [activeCategory, setActiveCategory] = useState("all");
  const [activeBranch, setActiveBranch] = useState<OutfitBranch | "all">("all");
  const [activeColor, setActiveColor] = useState("");
  const [activeSize, setActiveSize] = useState("");
  const [onlyAr, setOnlyAr] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortValue, setSortValue] = useState("newest");
  const catalogHeadingRef = useRef<HTMLHeadingElement>(null);

  const outfitsQuery = useQuery({
    queryKey: ["outfits"],
    queryFn: fetchOutfitsService,
  });
  const packagesQuery = useQuery({
    queryKey: ["packages"],
    queryFn: fetchPackagesService, enabled: !exchange,
  });

  const isInitialLoading = outfitsQuery.isPending || (!exchange && packagesQuery.isPending);
  const isFetching = outfitsQuery.isFetching || packagesQuery.isFetching;

  const hasActiveFilters =
    activeCategory !== "all" ||
    activeBranch !== "all" || Boolean(activeColor || activeSize) || onlyAr ||
    searchQuery.trim() !== "" ||
    sortValue !== "newest";

  const catalog = useMemo(() => (outfitsQuery.data ?? []).filter(outfit => !exchange || matchesExchange(outfit, exchange)), [outfitsQuery.data, exchange]);
  const discovery = useMemo(() => {
    const outfits = sortArrayByLatestDate(catalog);
    return {
      categories: CATEGORIES.filter((category) =>
        outfits.some((outfit) => matchesOutfitCategory(outfit, category)),
      ),
      arOutfits: outfits.filter((outfit) => getOutfitArFit(outfit).canTryInAR),
    };
  }, [catalog]);

  const focusCatalog = () => {
    requestAnimationFrame(() => catalogHeadingRef.current?.focus());
  };

  const visibleItems = useMemo(() => {
    const outfits = catalog;
    const packages = exchange ? [] : packagesQuery.data ?? [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const arOutfits = onlyAr ? new Set(discovery.arOutfits) : null;

    const filteredOutfits = outfits?.filter((outfit) => {
      const searchableText = [
        outfit.name,
        outfit.category,
        outfit.description,
        getOutfitBranchLabel(outfit.branch),
        ...(outfit.variants || []).flatMap((variant) => [
          variant.color,
          ...variant.sizes.map((size) => size.size),
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesCategory = matchesOutfitCategory(outfit, activeCategory);
      const matchesBranch =
        activeBranch === "all" || outfit.branch === activeBranch;
      const matchesSearch =
        !normalizedQuery || searchableText.includes(normalizedQuery);

      return matchesCategory && matchesBranch && matchesSearch &&
        matchesOutfitFilters(outfit, {...emptyOutfitFilters, color: activeColor, size: activeSize}) &&
        (!arOutfits || arOutfits.has(outfit));
    });

    const filteredPackages = packages.filter((packageItem) => {
      const itemCount = packageItem.items?.length ?? 0;
      if (itemCount === 0) return false;

      const searchableText = [
        packageItem.name,
        "package",
        `${itemCount} outfits`,
      ]
        .join(" ")
        .toLowerCase();

      const matchesCategory =
        activeCategory === "all" || activeCategory.toLowerCase() === "packages";
      return (
        !onlyAr && !activeColor && !activeSize && matchesCategory &&
        (!normalizedQuery || searchableText.includes(normalizedQuery))
      );
    });

    const sortedOutfits = filteredOutfits.map((outfit) => ({
      kind: "outfit" as const,
      item: outfit,
      date: outfit.createdAt,
      createdAt: outfit.createdAt,
      price: Number(outfit.price || 0),
      name: outfit.name,
    }));
    const sortedPackages = filteredPackages.map((packageItem) => ({
      kind: "package" as const,
      item: packageItem,
      date: packageItem.createdAt,
      createdAt: packageItem.createdAt,
      price: Number(packageItem.purchaseTotal || 0),
      name: packageItem.name,
    }));
    const sortedItems = [...sortedOutfits, ...sortedPackages];

    if (sortValue === "price-asc") {
      return sortedItems.sort((a, b) => a.price - b.price);
    }

    if (sortValue === "price-desc") {
      return sortedItems.sort((a, b) => b.price - a.price);
    }

    if (sortValue === "name-asc") {
      return sortedItems.sort((a, b) => a.name.localeCompare(b.name));
    }

    return sortArrayByLatestDate(sortedItems);
  }, [
    activeBranch,
    activeCategory,
    activeColor,
    activeSize,
    discovery.arOutfits,
    onlyAr,
    catalog, exchange,
    packagesQuery.data,
    searchQuery,
    sortValue,
  ]);

  return (
    <motion.div
      className="space-y-8 pb-[calc(5rem+env(safe-area-inset-bottom))] md:space-y-12"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-full max-w-7xl justify-end px-4 pr-[max(1rem,env(safe-area-inset-right))] md:px-6 md:pr-[max(1.5rem,env(safe-area-inset-right))]">
        {!exchange && <BrowsePriceModeSlider value={priceMode} onChange={setPriceMode} label="Browse prices" />}
      </div>

      <motion.div variants={fadeInUp}>
        <OutfitFilterBar search={searchQuery} onSearchChange={setSearchQuery}
          groups={[
            {label: "Category", options: discovery.categories.map((value) => ({value, label: value})),
              selected: activeCategory === "all" ? [] : [activeCategory], onChange: ([value]) => setActiveCategory(value ?? "all")},
            ...outfitFilterGroups(catalog, {...emptyOutfitFilters, color: activeColor, size: activeSize}, (update) => {
              if (update.color !== undefined) setActiveColor(update.color);
              if (update.size !== undefined) setActiveSize(update.size);
            }).filter(({label}) => label === "Color" || label === "Size"),
            {label: "Branch", options: OUTFIT_BRANCHES,
              selected: activeBranch === "all" ? [] : [activeBranch],
              onChange: ([value]) => setActiveBranch(value === "main" || value === "stadium" ? value : "all")},
            {label: "Try-on", options: [{value: "ar", label: "AR try-on available"}],
              selected: onlyAr ? ["ar"] : [], onChange: (values) => setOnlyAr(values.includes("ar"))},
          ]}
          onReset={() => {
            setActiveCategory("all");
            setActiveBranch("all");
            setActiveColor("");
            setActiveSize("");
            setOnlyAr(false);
          }}
          sort={<DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-9 rounded-full"><ArrowUpDown /> Sort</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={sortValue} onValueChange={setSortValue}>
                {SORT_OPTIONS.map(({value, label}) => <DropdownMenuRadioItem key={value} value={value}>
                  {label}
                </DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>}
        />
      </motion.div>

      {!hasActiveFilters && discovery.arOutfits.length > 0 && (
        <section aria-labelledby="browse-ar" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="browse-ar" className="text-xl font-semibold text-primary md:text-2xl">
                Try on with our AR feature
              </h2>
            </div>
            <a
              href="#browse-catalog"
              className="text-base font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
              onClick={() => {
                setOnlyAr(true);
                focusCatalog();
              }}
            >
              View All
            </a>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {discovery.arOutfits.slice(0, 4).map((outfit) => (
              <OutfitCard priceMode={priceMode} key={outfit._id ?? outfit.referenceID ?? outfit.name} outfit={outfit} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="browse-catalog" className="space-y-4">
        <h2
          id="browse-catalog"
          ref={catalogHeadingRef}
          tabIndex={-1}
          className="scroll-mt-24 text-xl font-semibold text-primary outline-none md:text-2xl"
        >
          {onlyAr ? "Outfits with AR try-on" : activeCategory === "all" ? (exchange ? "Outfits available for exchange" : "Full collection") : activeCategory}
        </h2>
        {/* ── Outfit grid, skeleton, or empty state ── */}
        {isInitialLoading || (isFetching && visibleItems.length === 0) ? (
          <BrowseGridSkeleton />
        ) : visibleItems.length === 0 ? (
          <motion.div variants={scaleIn}>
            <EmptyState icon={PackageSearch} title={hasActiveFilters ? "No items match your search" : "No items available"} />
          </motion.div>
        ) : (
          <div
            className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
          >
            <AnimatePresence mode="popLayout">
              {visibleItems.map((entry) => (
                <motion.div
                  layout
                  key={
                    entry.kind === "outfit"
                      ? `outfit-${entry.item._id}`
                      : `package-${entry.item._id}`
                  }
                  variants={staggerItem}
                  exit="exit"
                  whileHover={{y: -6}}
                  whileTap={{scale: 0.98}}
                >
                  {entry.kind === "outfit" ? (
                    <OutfitCard priceMode={priceMode} outfit={entry.item} />
                  ) : (
                    <PackageCard priceMode={priceMode} packageItem={entry.item} />
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </section>
    </motion.div>
  );
}
