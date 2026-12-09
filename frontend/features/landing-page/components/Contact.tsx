import React from "react";
import Link from "next/link";
import {ArrowRight} from "lucide-react";

import Reveal from "@/features/landing-page/components/Reveal";
import {contactData} from "@/features/landing-page/data";

export default function Contact() {
  return (
    <section
      id="contacts"
      className="relative scroll-mt-24 overflow-hidden bg-white py-16 md:py-24"
    >
      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 md:px-6">
        <Reveal>
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <h2 className="text-4xl font-semibold text-primary md:text-5xl">
              Visit us in Naic.
            </h2>
            <p className="text-lg text-muted-foreground">{contactData.hours}</p>
          </div>
        </Reveal>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {contactData.locations.map((location, index) => (
            <Reveal key={location.name} delay={index * 100}>
              <iframe
                src={location.mapEmbed}
                className="h-64 w-full md:h-72"
                style={{border: 0}}
                allowFullScreen
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                title={`${location.name} location`}
              />

              <p className="mt-6 text-xl font-semibold text-primary">
                {location.name}
              </p>
              <p className="mt-1 text-muted-foreground">{location.address}</p>
              <Link
                href={location.mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 font-semibold text-foreground underline underline-offset-4"
              >
                Get directions
                <ArrowRight className="size-4" />
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
