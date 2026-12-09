"use client";

import Image from "next/image";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {Shirt} from "lucide-react";
import {Button} from "@/components/ui/button";
import {EmptyState} from "@/components/ui/empty-state";
import {fetchOutfitsService} from "@/features/admin-dashboard/inventory-tab/services/outfitService";
import Reveal from "@/features/landing-page/components/Reveal";
import {topOutfitsData} from "@/features/landing-page/data";
import {useCarousel} from "@/features/landing-page/hooks/useCarousel";
import {buildOutfitPath} from "@/lib/reference-path";

const FALLBACK_IMAGE = "/assets/images/landing-page/suit.jpg";
const MAX_OUTFITS = 8;
const TRACK = "mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 sm:gap-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const SLIDE = "w-[82%] shrink-0 snap-start sm:w-[calc((100%-1.5rem)/2)] lg:w-[calc((100%-4.5rem)/4)]";

function formatPrice(value?: string) {
  if (!value) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? `₱${amount.toLocaleString("en-PH")}` : null;
}

export default function TopOutfits() {
  const router = useRouter();
  const {data: outfits = [], isLoading} = useQuery({queryKey: ["outfits"], queryFn: fetchOutfitsService});
  const featuredOutfits = outfits.slice(0, MAX_OUTFITS);
  const {setContainerRef, interactionHandlers} = useCarousel({itemCount: featuredOutfits.length});

  return (
    <section id="outfits" className="scroll-mt-24 overflow-hidden bg-white py-16 md:py-24">
      <div className="mx-auto w-full max-w-7xl px-4 md:px-6">
        <Reveal>
          <header className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="font-landing-serif text-4xl font-light leading-tight text-primary md:text-5xl">Top outfits</h2>
          </header>
        </Reveal>

        {isLoading ? (
          <div ref={setContainerRef} {...interactionHandlers} role="region" aria-roledescription="carousel" aria-label="Top outfits" className={TRACK}>
            {Array.from({length: 4}).map((_, index) => <div key={index} data-carousel-slide className={`${SLIDE} aspect-[3/4] animate-pulse rounded-xl bg-muted`} />)}
          </div>
        ) : featuredOutfits.length > 0 ? (
          <div ref={setContainerRef} {...interactionHandlers} role="region" aria-roledescription="carousel" aria-label="Top outfits" className={TRACK}>
            {featuredOutfits.map((outfit, index) => {
              const price = formatPrice(outfit.rentalPrice ?? outfit.price);
              const imageSrc = typeof outfit.imageURL === "string" ? outfit.imageURL : FALLBACK_IMAGE;
              const detailHref = buildOutfitPath(outfit.referenceID) || buildOutfitPath(outfit._id);
              return (
                <Reveal key={outfit._id ?? outfit.referenceID ?? index} delay={index * 80} data-carousel-slide role="group" aria-roledescription="slide" aria-label={`Outfit ${index + 1} of ${featuredOutfits.length}`} className={SLIDE}>
                  <article>
                    <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-muted">
                      {detailHref && <Link href={detailHref} aria-label={`View ${outfit.name}`} draggable={false} className="absolute inset-0 z-10 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none" />}
                      <Image src={imageSrc} alt={outfit.name || "Outfit"} fill draggable={false} sizes="(max-width: 640px) 82vw, (max-width: 1024px) 50vw, 25vw" className="object-cover" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold leading-snug text-primary">{outfit.name}</h3>
                    <div className="mt-1 flex justify-between gap-3 text-sm text-muted-foreground"><span>{outfit.category}</span>{price && <span className="shrink-0 text-primary">{price}</span>}</div>
                  </article>
                </Reveal>
              );
            })}
          </div>
        ) : <EmptyState icon={Shirt} title="No outfits available yet" className="mt-12" />}

        {featuredOutfits.length > 0 && <Reveal className="flex justify-center"><Button size="lg" onClick={() => router.push("/dashboard/browse")} className="mt-8 h-11 px-6 text-sm">{topOutfitsData.ctaText}</Button></Reveal>}
      </div>
    </section>
  );
}
