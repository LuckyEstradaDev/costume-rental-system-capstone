"use client";

import Image from "next/image";
import Link from "next/link";
import {usePathname} from "next/navigation";
import React, {useEffect, useState} from "react";
import coloredLogo from "@/assets/business-logo/Colored-logo.png";
import whiteLogo from "@/assets/business-logo/white-logo.png";

const navItems = [
  {label: "Collections", href: "/#outfits"},
  {label: "Services", href: "/#services"},
  {label: "Try-On", href: "/#ar"},
  {label: "Visit", href: "/#contacts"},
];

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const updateScroll = () => setIsScrolled(window.scrollY > 8);
    updateScroll();
    window.addEventListener("scroll", updateScroll, {passive: true});
    return () => window.removeEventListener("scroll", updateScroll);
  }, []);

  const handleBrandClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/") {
      return;
    }

    event.preventDefault();
    window.scrollTo({top: 0, behavior: "smooth"});
  };

  const handleNavClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
    if (pathname !== "/") return;
    const hash = href.replace("/", "");
    const target = document.querySelector(hash);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({behavior: "smooth", block: "start"});
    setIsMenuOpen(false);
  };

  return (
    <header className={`fixed inset-x-0 top-0 z-[60] w-full transition-all duration-300 ease-out ${isScrolled ? "bg-background/45 shadow-sm backdrop-blur-md" : "bg-transparent shadow-none backdrop-blur-0"}`}>
      <div className="relative mx-auto w-full max-w-[1700px] px-5 md:px-[clamp(24px,5.5vw,104px)]">
        <nav className="flex min-h-[4.25rem] items-center justify-between md:gap-8">
          <Link
            href="/"
            className="flex items-center gap-2"
            onClick={handleBrandClick}
          >
            <Image src={isScrolled ? coloredLogo : whiteLogo} alt="Morena Gowns and Barongs" priority className="h-10 w-auto md:h-11" />
          </Link>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((prev) => !prev)}
            className={`inline-flex h-10 w-10 items-center justify-center md:hidden ${isScrolled ? "text-primary" : "text-white"}`}
          >
            <span className="sr-only">Menu</span>
            <span className="space-y-1.5">
              <span className="block h-0.5 w-5 bg-current" />
              <span className="block h-0.5 w-5 bg-current" />
              <span className="block h-0.5 w-5 bg-current" />
            </span>
          </button>

          <ul className={`absolute left-1/2 hidden -translate-x-1/2 items-center gap-x-5 whitespace-nowrap text-base md:flex lg:gap-x-9 ${isScrolled ? "text-foreground" : "text-white"}`}>
            {navItems.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className="transition-opacity hover:opacity-70"
                  onClick={(event) => handleNavClick(event, item.href)}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>

          <Link href="/dashboard/browse" className={`landing-cta ml-auto hidden min-h-10 items-center px-5 text-sm font-medium md:inline-flex ${isScrolled ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "bg-secondary text-primary hover:bg-secondary/90"}`}>Sign In</Link>
        </nav>

        {isMenuOpen && (
          <div className="absolute inset-x-4 top-full z-10 rounded-xl border border-border bg-white p-4 shadow-lg md:hidden">
            <ul className="flex flex-col gap-3 text-[14px] text-foreground">
              {navItems.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="block rounded-lg px-2 py-1 transition-colors hover:bg-muted"
                    onClick={(event) => handleNavClick(event, item.href)}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/dashboard/browse" className="landing-cta mt-4 inline-flex min-h-10 items-center bg-primary px-5 text-sm text-primary-foreground">Sign In</Link>
          </div>
        )}
      </div>
    </header>
  );
}
