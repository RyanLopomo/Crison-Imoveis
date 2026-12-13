import { Header } from "@/components/header";
import { Hero } from "@/components/hero";
import { PropertyTypes } from "@/components/propertyTypes";
import { FeaturedProperties } from "@/components/featuredProperties";
import { AboutSection } from "@/components/aboutSection";
import { ContactSection } from "@/components/contactSection";
import { Footer } from "@/components/footer";
import { getFeaturedProperties } from "@/lib/properties";
import { logServerError } from "@/lib/security";

export const dynamic = "force-dynamic";
export default async function Home() {
  const { properties, loadError } = await getFeaturedProperties().then(properties => ({ properties, loadError: false })).catch(error => { logServerError("home:featured", error); return { properties: [], loadError: true }; });
  return (
    <main className="min-h-screen bg-[#080808] text-white">
      <Header />
      <Hero />
      <PropertyTypes />
      <FeaturedProperties properties={properties} loadError={loadError} />
      <AboutSection />
      <ContactSection />
      <Footer />
    </main>
  );
}
