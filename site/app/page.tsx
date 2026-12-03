import { Agents } from "@/components/sections/agents";
import { Edit } from "@/components/sections/edit";
import { Faq } from "@/components/sections/faq";
import { Footer } from "@/components/sections/footer";
import { Formats } from "@/components/sections/formats";
import { Hero } from "@/components/sections/hero";
import { Install } from "@/components/sections/install";
import { Keys } from "@/components/sections/keys";
import { Local } from "@/components/sections/local";
import { Mark } from "@/components/sections/mark";
import { Nav } from "@/components/sections/nav";
import { Record } from "@/components/sections/record";
import { Screenshots } from "@/components/sections/screenshots";
import { Zoom } from "@/components/sections/zoom";
import { FAQ } from "@/lib/content";
import { SITE } from "@/lib/site";

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      description: SITE.description,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Linux",
      softwareVersion: SITE.version,
      license: SITE.licenceId,
      ...(SITE.repo ? { codeRepository: SITE.repo } : {}),
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function Page() {
  return (
    <>
      <Nav />
      <main id="main">
        <Hero />
        <Record />
        <Zoom />
        <Edit />
        <Formats />
        <Screenshots />
        <Mark />
        <Local />
        <Agents />
        <Keys />
        <Install />
        <Faq />
      </main>
      <Footer />
      <script
        type="application/ld+json"
        // oxlint-disable-next-line react/no-danger -- JSON-LD built from static constants
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </>
  );
}
