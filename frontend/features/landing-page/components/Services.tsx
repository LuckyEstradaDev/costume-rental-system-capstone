import Reveal from "@/features/landing-page/components/Reveal";
import {servicesData} from "@/features/landing-page/data";

export default function Services() {
  return (
    <section id="services" className="scroll-mt-24 bg-white">
      <div className="mx-auto w-full max-w-7xl px-4 md:px-6">
        <Reveal>
          <header className="mb-12 max-w-2xl md:mb-16">
            <h2 className="text-primary">{servicesData.title}</h2>
            <p className="mt-5 text-muted-foreground">{servicesData.description}</p>
          </header>
        </Reveal>
        <div className="border-t border-border">
          {servicesData.items.map((service, index) => (
            <Reveal key={service.title} delay={index * 80}>
              <article className="grid gap-4 border-b border-border py-9 md:grid-cols-[minmax(180px,0.75fr)_1.25fr] md:gap-16 md:py-12">
                <h3 className="font-landing-serif text-[clamp(32px,3vw,44px)] font-light leading-none text-primary">{service.title}</h3>
                <p className="max-w-[58ch] text-base leading-relaxed text-muted-foreground">{service.description}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
