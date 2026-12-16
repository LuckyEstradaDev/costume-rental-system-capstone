import Image from "next/image";
import Link from "next/link";
import Reveal from "@/features/landing-page/components/Reveal";

export default function Hero() {
  return (
    <section id="home" className="relative flex min-h-svh scroll-mt-20 items-center justify-center overflow-hidden bg-black px-5 py-24 text-center md:px-6">
      <Image src="/assets/images/landing-page/hero-bg.jpg" alt="Formal outfits at Morena" fill priority sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-black/65" aria-hidden="true" />
      <Reveal className="relative mx-auto max-w-5xl">
        <h1 className="font-landing-serif text-[clamp(40px,6vw,82px)] font-light leading-[1.05] tracking-[-0.01em] text-white">Find the <span className="text-secondary">Perfect Outfit</span> for Every Occasion</h1>
        <p className="mx-auto mt-7 max-w-[38ch] text-lg leading-relaxed text-white/85">Rent, buy and tailor gowns, barong and suits at Morena&apos;s in Naic, Cavite.</p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-x-8 gap-y-5">
          <Link href="/dashboard/browse" className="landing-cta inline-flex min-h-11 items-center bg-secondary px-6 text-sm font-medium text-primary transition-colors hover:bg-secondary/90">Sign In</Link>
        </div>
      </Reveal>
    </section>
  );
}
