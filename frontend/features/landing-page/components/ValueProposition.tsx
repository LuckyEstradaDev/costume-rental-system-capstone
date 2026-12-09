import Reveal from "@/features/landing-page/components/Reveal";
import {valuePropositionItems} from "@/features/landing-page/data";

export default function ValueProposition() {
  return (
    <section className="bg-muted" aria-labelledby="value-heading">
      <div className="mx-auto grid w-full max-w-7xl gap-12 px-4 md:px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-24">
        <Reveal>
          <div>
            <h2 id="value-heading" className="text-primary">For the moments that matter.</h2>
            <p className="mt-6 max-w-[38ch] text-muted-foreground">Discover a considered way to dress for every celebration, with the freedom to rent or own.</p>
          </div>
        </Reveal>
        <div className="grid gap-x-12 gap-y-10 sm:grid-cols-2">
          {valuePropositionItems.map((item, index) => (
            <Reveal key={item.title} delay={index * 60}>
              <article>
                <h3 className="text-lg font-semibold leading-snug text-primary">{item.title}</h3>
                <p className="mt-3 max-w-[36ch] text-base leading-relaxed text-muted-foreground">{item.description}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
