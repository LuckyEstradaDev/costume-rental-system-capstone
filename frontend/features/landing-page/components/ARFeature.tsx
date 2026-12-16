import Image from "next/image";
import Link from "next/link";
import Reveal from "@/features/landing-page/components/Reveal";
import {arFeatureData} from "@/features/landing-page/data";

export default function ARFeature() {
  return (
    <section id="ar" className="scroll-mt-20 bg-secondary">
      <div className="mx-auto grid w-full max-w-7xl items-center gap-10 px-4 md:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-20">
        <Reveal>
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-white lg:aspect-[5/6] lg:max-h-[640px]">
            <Image
              src="/assets/images/landing-page/About_US2.jpg"
              alt="Morena's virtual try-on preview"
              fill
              sizes="(max-width: 1024px) 100vw, 55vw"
              className="object-cover"
            />
          </div>
        </Reveal>
        <Reveal delay={120}>
          <div className="max-w-[34rem]">
            <h2 className="text-primary text-7xl!">{arFeatureData.title}.</h2>
            <p className="mt-6 max-w-[42ch] text-primary leading-relaxed text-muted-foreground">{arFeatureData.description}</p>
            <Link href="/dashboard/browse" className="landing-cta mt-8 inline-flex min-h-11 items-center bg-primary px-6 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover">{arFeatureData.ctaText}</Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
