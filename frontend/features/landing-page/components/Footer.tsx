import Image from "next/image";
import Link from "next/link";
import whiteLogo from "@/assets/business-logo/white-logo.png";
import {contactData, facebookUrl, footerData} from "@/features/landing-page/data";

const collections = ["Gowns", "Barong & Filipiniana", "Suits & Tuxedos", "Costumes"];
const services = [{label: "Rent", href: "/#services"}, {label: "Own", href: "/#services"}, {label: "Tailor", href: "/#services"}, {label: "Virtual try-on", href: "/#ar"}];

export default function Footer() {
  return (
    <footer className="bg-primary px-4 pt-20 pb-8 text-primary-foreground md:px-6">
      <div className="mx-auto max-w-7xl">
        <div className="grid gap-12 pb-16 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-10">
          <div>
            <Image src={whiteLogo} alt="Morena Gowns and Barongs" className="h-14 w-auto" />
            <p className="mt-6 max-w-[30ch] text-base leading-relaxed text-primary-foreground/75">{footerData.tagline}</p>
            <a href={facebookUrl} target="_blank" rel="noopener noreferrer" className="mt-7 inline-block border-b border-primary-foreground/60 pb-1 text-base hover:border-primary-foreground">Facebook</a>
          </div>
          <div><h2 className="text-base font-semibold">Collections</h2><ul className="mt-5 space-y-3 text-base text-primary-foreground/75">{collections.map((label) => <li key={label}><Link href="/#outfits" className="hover:text-primary-foreground">{label}</Link></li>)}</ul></div>
          <div><h2 className="text-base font-semibold">Services</h2><ul className="mt-5 space-y-3 text-base text-primary-foreground/75">{services.map((item) => <li key={item.label}><Link href={item.href} className="hover:text-primary-foreground">{item.label}</Link></li>)}</ul></div>
          <div><h2 className="text-base font-semibold">Visit</h2><ul className="mt-5 space-y-3 text-base text-primary-foreground/75">{contactData.locations.map((location) => <li key={location.name}><Link href="/#contacts" className="hover:text-primary-foreground">{location.name}</Link></li>)}<li>Open daily, 9:00 AM – 8:00 PM</li></ul></div>
        </div>
        <div className="border-t border-primary-foreground/20 pt-7 text-sm text-primary-foreground/65"><p>© {footerData.copyright}</p></div>
      </div>
    </footer>
  );
}
