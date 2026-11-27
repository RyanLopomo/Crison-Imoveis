"use client";

import { motion } from "framer-motion";
import { MapPin } from "lucide-react";
import { propertyContactLink } from "@/lib/property-contact";
import Image from "next/image";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

type Property = {
  id: string;
  title: string;
  city?: string;
  neighborhood?: string;
  location?: string;
  price: number | string;
  category: string;
  imageUrl?: string;
  image?: string;
  imageUrls?: string[];
};

export function PropertyCard({ property }: { property: Property }) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const images = property.imageUrls?.length ? property.imageUrls : [property.imageUrl || property.image || ""];
  const photo = images[photoIndex] || images[0];
  return (
    <motion.article
      data-property-id={property.id}
      initial={{ opacity: 0, y: 35 }}
      whileInView={{ opacity: 1, y: 0 }}
      whileHover={{ y: -8 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5 }}
      className="group overflow-hidden rounded-2xl border border-white/10 bg-black transition hover:border-[#D6A84F]/50"
    >
      <div className="relative h-64 overflow-hidden">
        <motion.div
          whileHover={{ scale: 1.08 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="relative h-full"
        >
          {photo && <Image src={photo} alt={`${property.title} — foto ${photoIndex + 1}`} fill sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover" />}
        </motion.div>

        <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />

        <span className="absolute left-4 top-4 rounded-full bg-black/60 px-4 py-2 text-xs font-bold uppercase tracking-widest text-[#D6A84F] backdrop-blur">
          {property.category}
        </span>
        {images.length > 1 && <div className="absolute bottom-3 right-3 flex items-center gap-2 rounded-full bg-black/80 px-1 text-xs text-white/90">
          <button type="button" aria-label={`Foto anterior de ${property.title}`} onClick={() => setPhotoIndex(index => (index - 1 + images.length) % images.length)} className="flex h-11 w-11 items-center justify-center rounded-full hover:text-[#D6A84F] focus-visible:outline-2 focus-visible:outline-[#D6A84F]"><ChevronLeft size={18} /></button>
          <span aria-live="polite">{photoIndex + 1}/{images.length}</span>
          <button type="button" aria-label={`Próxima foto de ${property.title}`} onClick={() => setPhotoIndex(index => (index + 1) % images.length)} className="flex h-11 w-11 items-center justify-center rounded-full hover:text-[#D6A84F] focus-visible:outline-2 focus-visible:outline-[#D6A84F]"><ChevronRight size={18} /></button>
        </div>}
      </div>

      <div className="p-5">
        <h3 className="text-xl font-semibold">{property.title}</h3>

        <div className="mt-2 flex items-center gap-2 text-white/60">
          <MapPin size={16} />
          {property.city
            ? `${property.city} - ${property.neighborhood}`
            : property.location}
        </div>

        <p className="mt-4 text-lg font-bold text-[#D6A84F]">
          {typeof property.price === "number"
            ? `R$ ${property.price.toLocaleString("pt-BR")}`
            : property.price}
        </p>

        <motion.a
          whileTap={{ scale: 0.95 }}
          href={propertyContactLink(property)}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 block w-full rounded-full bg-white p-3 text-center font-bold text-black transition hover:bg-[#D6A84F]"
        >
          Tenho interesse
        </motion.a>
      </div>
    </motion.article>
  );
}
