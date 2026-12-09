"use client";

import Image from "next/image";
import Link from "next/link";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Star} from "lucide-react";
import {fetchOutfitsService} from "@/features/admin-dashboard/inventory-tab/services/outfitService";
import {getAllReviewsService} from "@/features/admin-dashboard/reviews-tab/services/reviewService";
import {buildOutfitPath} from "@/lib/reference-path";
import {contactData, facebookUrl} from "../data";

const asset = "/assets/images/landing-page/";

const services = [
  {title: "Rent", description: "Gowns, tuxedos, suits and costumes for weddings, galas, theater or a single event.", link: "Browse rentals", image: "gown.jpg"},
  {title: "Own", description: "Buy a gown, suit or barong when you want a look to keep beyond one occasion.", link: "Shop pieces", image: "suit.jpg"},
  {title: "Tailor", description: "Alterations for comfort and fit, so every piece feels made for you before your event.", link: "Ask about alterations", image: "About_US2.jpg"},
];

const topOutfits = [
  {name: "Purple Gown", category: "Gown", price: "₱1,500", image: "gown.jpg"},
  {name: "Midnight Blue Formal Suit", category: "Suit", price: "₱1,500", image: "suit.jpg"},
  {name: "Ivory Elegance Filipiniana", category: "Filipiniana", price: "₱1,500", image: "About_US1.jpg"},
  {name: "Classic Heritage Filipiniana", category: "Filipiniana", price: "₱1,499", image: "About_US2.jpg"},
];

export default function LandingPage() {
  const [branchIndex, setBranchIndex] = useState(0);
  const branch = contactData.locations[branchIndex];
  const {data: outfits = []} = useQuery({queryKey: ["outfits"], queryFn: fetchOutfitsService});
  const {data: reviews = [], isLoading: reviewsLoading} = useQuery({queryKey: ["landing-reviews"], queryFn: getAllReviewsService});
  const featuredReviews = reviews.filter((review) => !review.commentHidden && review.comment?.trim()).slice(0, 4);

  return (
    <div className="morena-landing">
      <header className="nav">
        <a className="logo" href="#top">MORENA</a>
        <ul>
          <li><a href="#collections">Collections</a></li>
          <li><a href="#services">Services</a></li>
          <li><a href="#try-on">Try-On</a></li>
          <li><a href="#visit">Visit</a></li>
        </ul>
        <a className="btn" href="#book">Book a fitting</a>
      </header>

      <main id="top">
        <section className="hero" aria-label="Welcome">
          <Image className="hero-image" src={asset + "hero-bg.jpg"} alt="Formal outfits at Morena" fill priority sizes="100vw" />
          <div className="hero-copy">
            <h1 className="h1">Elegant outfits for every moment.</h1>
            <p>Rent, buy and tailor gowns, barong and suits at Morena’s in Naic, Cavite.</p>
            <div className="hero-actions">
              <a className="btn" href="#book">Book a fitting</a>
            </div>
          </div>
        </section>

        <section className="value" aria-labelledby="value-h">
          <div className="value-collage" aria-hidden="true">
            {["gown.jpg", "About_US1.jpg", "suit.jpg", "About_US2.jpg", "hero-gown.png", "hero-bg.jpg"].map((image, index) => (
              <div className={`value-photo value-photo-${index + 1}`} key={`${image}-${index}`}>
                <Image src={asset + image} alt="" fill sizes="(max-width: 700px) 33vw, 18vw" />
              </div>
            ))}
          </div>
          <div className="value-copy">
            <p className="eyebrow">The Morena experience</p>
            <h2 className="h2" id="value-h">Rent for the night.<br />Own for good.<br />Tailored to fit.</h2>
            <dl>
              <div><dt>Wide selection</dt><dd>Gowns, barong, Filipiniana, suits and costumes in Naic.</dd></div>
              <div><dt>Family-run</dt><dd>The same team has fitted Naic families since 2018.</dd></div>
              <div><dt>Try before you book</dt><dd>Preview an outfit on your camera, then come in to fit it.</dd></div>
            </dl>
          </div>
        </section>

        <section className="services" id="services" aria-label="Services">
          <div className="section-heading"><p className="eyebrow">Find your occasion</p><h2 className="h2">Your look, your way.</h2></div>
          {services.map((service, index) => (
            <article className={`service${index === 1 ? " flip" : ""}`} key={service.title}>
              <div className="media"><Image src={asset + service.image} alt={service.title + " at Morena"} fill sizes="(max-width: 900px) 100vw, 50vw" /></div>
              <div>
                <h2 className="h2">{service.title}</h2>
                <p className="body">{service.description}</p>
                <Link className="link" href={service.title === "Tailor" ? "#book" : "/dashboard/browse"}>{service.link}</Link>
              </div>
            </article>
          ))}
        </section>

        <section className="testimonials" id="reviews" aria-labelledby="reviews-h">
          <div className="section-heading text-white"><p className="eyebrow">From our customers</p><h2 className="h2" id="reviews-h">Words from the fitting room.</h2></div>
          {reviewsLoading ? <p className="review-status">Loading customer reviews…</p> : featuredReviews.length ? (
            <div className="review-grid">
              {featuredReviews.map((review, index) => {
                const stars = Math.min(5, Math.max(0, Math.round(review.stars)));
                return <article className="review-card" key={review._id ?? index}>
                  <div className="review-stars" aria-label={`${stars} out of 5 stars`}>{Array.from({length: stars}, (_, star) => <Star key={star} size={15} fill="currentColor" aria-hidden="true" />)}</div>
                  <blockquote>“{review.comment?.trim()}”</blockquote>
                  <p className="review-author">{review.userSnapshot?.fullname || "Customer"}</p>
                </article>;
              })}
            </div>
          ) : <p className="review-status">Customer stories are coming soon.</p>}
        </section>

        <section className="about" aria-labelledby="about-h">
          <div className="a-copy">
            <h2 className="h2" id="about-h">Dressing Naic since 2018.</h2>
            <p className="body">Morena’s began as a family-run rental and tailoring shop. Today we dress weddings, debuts, graduations and pageants from two branches.</p>
            <p className="body">Come in, try it on, and we will take care of the fit.</p>
          </div>
          <div className="big"><Image src={asset + "About_US1.jpg"} alt="Morena's shop" fill sizes="(max-width: 900px) 100vw, 35vw" /></div>
          <div className="small-img"><Image src={asset + "About_US2.jpg"} alt="Morena's tailoring" fill sizes="25vw" /></div>
        </section>

        <section className="ar" id="try-on" aria-labelledby="ar-h">
          <div className="a-copy">
            <h2 className="h2" id="ar-h">See it on you before you rent.</h2>
            <p>Turn on your camera and preview an outfit in real time before you book.</p>
            <Link className="btn on-dark" href="/dashboard/browse">Try on an outfit</Link>
          </div>
          <div className="media"><Image src={asset + "hero-gown.png"} alt="Gown for virtual try-on" fill sizes="(max-width: 900px) 100vw, 50vw" /></div>
        </section>

        <section className="outfits" id="collections" aria-labelledby="out-h">
          <div className="outfits-head">
            <h2 className="h2" id="out-h">Top outfits</h2>
            <a className="link" href="#book">Ask about sizes and availability</a>
          </div>
          <div className="grid">
            {topOutfits.map((outfit) => {
              const savedOutfit = outfits.find((item) => item.name.toLowerCase() === outfit.name.toLowerCase());
              const detailPath = savedOutfit && (buildOutfitPath(savedOutfit.referenceID) || buildOutfitPath(savedOutfit._id));
              const image = typeof savedOutfit?.imageURL === "string" ? savedOutfit.imageURL : asset + outfit.image;

              return (
                <Link className="item" href={detailPath || "/dashboard/browse"} key={outfit.name}>
                  <div className="media"><Image src={image} alt={outfit.name} fill sizes="(max-width: 900px) 50vw, 25vw" /></div>
                  <h3>{outfit.name}</h3>
                  <p className="small"><span>{outfit.category}</span><span>{outfit.price}</span></p>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="visit" id="visit" aria-labelledby="visit-h">
          <div>
            <h2 className="h2" id="visit-h">Visit us in Naic.</h2>
            <div className="tabs" role="tablist" aria-label="Branches">
              <button className="tab" type="button" role="tab" id="t0" aria-selected={branchIndex === 0} aria-controls="panel" onClick={() => setBranchIndex(0)}>P. Poblete Main</button>
              <button className="tab" type="button" role="tab" id="t1" aria-selected={branchIndex === 1} aria-controls="panel" onClick={() => setBranchIndex(1)}>Stadium</button>
            </div>
            <div className="panel" id="panel" role="tabpanel" aria-labelledby={`t${branchIndex}`}>
              <h3 className="h3">{branch.name}</h3>
              <p>{branchIndex === 0 ? "P. Poblete St, Naic, Cavite" : "Stadium, Naic, Cavite"}</p>
              <a className="link" href={branch.mapUrl} target="_blank" rel="noopener noreferrer">Get directions</a>
            </div>
            <p className="hours">Open daily, 9:00 AM – 8:00 PM</p>
            <a className="btn" href={facebookUrl} target="_blank" rel="noopener noreferrer" id="book">Message us on Facebook</a>
          </div>
          <div className="map"><iframe src={branch.mapEmbed} title={branch.name + " map"} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /></div>
        </section>
      </main>

      <footer>
        <div className="f-top">
          <div><a className="logo" href="#top">MORENA</a><p>Elegant outfits for every moment. Rent, buy and tailor with confidence.</p></div>
          <div><h4>Collections</h4><ul><li><a href="#collections">Gowns</a></li><li><a href="#collections">Barong &amp; Filipiniana</a></li><li><a href="#collections">Suits &amp; Tuxedos</a></li><li><a href="#collections">Costumes</a></li></ul></div>
          <div><h4>Services</h4><ul><li><a href="#services">Rent</a></li><li><a href="#services">Own</a></li><li><a href="#services">Tailor</a></li><li><a href="#try-on">Virtual try-on</a></li></ul></div>
          <div><h4>Visit</h4><ul><li><a href="#visit">P. Poblete Main Branch</a></li><li><a href="#visit">Stadium Branch</a></li><li>Open daily, 9:00 AM – 8:00 PM</li></ul></div>
        </div>
        <p className="f-bottom">© 2026 Morena. All rights reserved.</p>
      </footer>
    </div>
  );
}
