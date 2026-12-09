"use client";

import React, {useCallback, useEffect, useRef, useState} from "react";
import Image from "next/image";
import Link from "next/link";
import {ArrowLeft, ArrowRight, Star} from "lucide-react";
import {useQuery} from "@tanstack/react-query";

import {Button} from "@/components/ui/button";
import {getAllReviewsService} from "@/features/admin-dashboard/reviews-tab/services/reviewService";
import Reveal from "@/features/landing-page/components/Reveal";

const CAROUSEL_TRACK =
  "flex snap-x snap-mandatory items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:w-3/4";
const CAROUSEL_SLIDE =
  "w-full shrink-0 snap-start border-border md:w-1/3 md:border-l";

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function PlaceholderCard({index}: {index: number}) {
  const sample = [
    {stars: 5, comment: "A customer's words about renting a gown will go here."},
    {stars: 4, comment: "A customer's words about their barong or Filipiniana will go here."},
  ][index % 2];

  return (
    <div
      aria-hidden
      className="flex flex-col justify-between gap-8 border-border p-8 md:w-1/3 md:border-l md:p-10"
    >
      <div>
        <div className="flex items-center gap-1">
          {Array.from({length: 5}).map((_, i) => (
            <Star
              key={i}
              size={15}
              className={i < sample.stars ? "fill-primary text-primary" : "text-primary"}
            />
          ))}
        </div>
        <p className="mt-3 line-clamp-6 text-lg leading-relaxed text-foreground/80 md:text-xl">
          &ldquo;{sample.comment}&rdquo;
        </p>
      </div>
      <div className="flex items-center gap-3">
        <div className="size-10 shrink-0 rounded-full bg-muted" />
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-primary">Customer name</h3>
          <p className="text-xs text-muted-foreground">Sample review</p>
        </div>
      </div>
    </div>
  );
}

export default function Testimonial() {
  const {data: reviews = [], isLoading} = useQuery({
    queryKey: ["landing-reviews"],
    queryFn: getAllReviewsService,
  });

  const showLoading = isLoading;

  const featuredReviews = reviews.filter((review) => review.comment?.trim());
  const hasReviews = featuredReviews.length > 0;

  const averageStars = reviews.length
    ? reviews.reduce((sum, review) => sum + review.stars, 0) / reviews.length
    : 0;
  const summaryValue = hasReviews ? averageStars.toFixed(1) : "4.7";
  const summaryStars = hasReviews
    ? Math.min(5, Math.max(0, Math.round(averageStars)))
    : 5;
  const summaryCount = hasReviews ? reviews.length : 3;

  const trackRef = useRef<HTMLDivElement>(null);
  const isPaused = useRef(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const updateScrollState = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setCanGoBack(track.scrollLeft > 1);
    setIsOverflowing(track.scrollWidth > track.clientWidth + 2);
  }, []);

  const scrollByStep = useCallback((direction: 1 | -1) => {
    const track = trackRef.current;
    const slide = track?.firstElementChild as HTMLElement | null;
    if (!track || !slide) return;

    const behavior: ScrollBehavior = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches
      ? "auto"
      : "smooth";
    const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;

    if (direction === 1 && atEnd) {
      track.scrollTo({left: 0, behavior});
      return;
    }
    track.scrollBy({left: direction * slide.offsetWidth, behavior});
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [updateScrollState, featuredReviews.length]);

  useEffect(() => {
    if (
      !isOverflowing ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!isPaused.current) scrollByStep(1);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isOverflowing, scrollByStep]);

  return (
    <section
      id="reviews"
      className="relative scroll-mt-24 overflow-hidden bg-black py-16 md:py-24"
    >
      <Image
        src="/assets/images/landing-page/testimonials-bg.jpg"
        alt=""
        fill
        sizes="100vw"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-black/65" aria-hidden="true" />
      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 md:px-6">
        <h2 className="text-4xl font-semibold text-white! md:text-5xl">
          From our customers
        </h2>

        {showLoading ? (
          <div className="mt-10 h-64 animate-pulse bg-white" />
        ) : (
          <>
            <div
              className="mt-10 flex flex-col border border-border bg-white md:flex-row"
              onMouseEnter={() => (isPaused.current = true)}
              onMouseLeave={() => (isPaused.current = false)}
              onFocus={() => (isPaused.current = true)}
              onBlur={() => (isPaused.current = false)}
            >
              <div className="flex shrink-0 flex-col items-center justify-center border-b border-border px-8 py-10 text-center md:w-1/4 md:border-b-0">
                <p className="text-4xl font-semibold text-primary md:text-5xl">
                  {summaryValue}
                </p>
                <div
                  className="mt-3 flex items-center gap-1"
                  aria-label={`${summaryValue} out of 5 stars`}
                >
                  {Array.from({length: 5}).map((_, i) => (
                    <Star
                      key={i}
                      size={18}
                      aria-hidden="true"
                      className={i < summaryStars ? "fill-primary text-primary" : "text-primary"}
                    />
                  ))}
                </div>
                <p className="mt-3 text-sm font-semibold text-primary">
                  {summaryCount} {summaryCount === 1 ? "review" : "reviews"}
                </p>
                {!hasReviews && (
                  <p className="mt-2 text-xs text-muted-foreground">Sample rating</p>
                )}
              </div>

              {hasReviews ? (
                <div
                  ref={trackRef}
                  onScroll={updateScrollState}
                  role="region"
                  aria-roledescription="carousel"
                  aria-label="Customer reviews"
                  className={CAROUSEL_TRACK}
                >
                  {featuredReviews.map((review, index) => {
                    const name = review.userSnapshot?.fullname || "Customer";
                    const stars = Math.min(
                      5,
                      Math.max(0, Math.round(review.stars)),
                    );

                    return (
                      <Reveal
                        key={review._id ?? `${name}-${review.createdAt}`}
                        delay={index * 80}
                        role="group"
                        aria-roledescription="slide"
                        aria-label={`Review ${index + 1} of ${featuredReviews.length}`}
                        className={CAROUSEL_SLIDE}
                      >
                        <article className="flex h-full flex-col justify-between gap-8 overflow-hidden p-8 md:p-20">
                          <div>
                            <div className="flex items-center gap-1" aria-label={`${stars} out of 5 stars`}>
                              {Array.from({length: 5}).map((_, i) => (
                                <Star
                                  key={i}
                                  size={15}
                                  aria-hidden="true"
                                  className={i < stars ? "fill-primary text-primary" : "text-primary"}
                                />
                              ))}
                            </div>
                            <p className="mt-3 line-clamp-6 text-lg leading-relaxed text-foreground/80 md:text-xl">
                              &ldquo;{review.comment}&rdquo;
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="testimonial-avatar relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-semibold text-white">
                              {review.profilePicture ? <Image src={review.profilePicture} alt="" fill sizes="40px" className="object-cover" unoptimized /> : getInitials(name)}
                            </div>
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-primary">
                                {name}
                              </h3>
                              {review.createdAt && (
                                <p className="text-xs text-muted-foreground">
                                  {formatDate(review.createdAt)}
                                </p>
                              )}
                            </div>
                          </div>
                        </article>
                      </Reveal>
                    );
                  })}
                </div>
              ) : (
                Array.from({length: 2}).map((_, index) => (
                  <PlaceholderCard key={index} index={index} />
                ))
              )}
            </div>

            {hasReviews && isOverflowing && (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => scrollByStep(-1)}
                  aria-label="Previous reviews"
                  className="flex size-14 items-center justify-center bg-white text-primary transition-colors hover:bg-muted"
                >
                  <ArrowLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollByStep(1)}
                  aria-label="Next reviews"
                  className="flex size-14 items-center justify-center bg-white text-primary transition-colors hover:bg-muted"
                >
                  <ArrowRight className="size-5" />
                </button>
              </div>
            )}

            {!hasReviews && (
              <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-lg font-semibold text-white">
                  Reviews will appear here after your first rental.
                </p>
                <Button asChild size="lg" className="h-11 gap-2 px-6 text-sm">
                  <Link href="/dashboard/browse">
                    Browse outfits
                    <ArrowRight className="size-5" />
                  </Link>
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
