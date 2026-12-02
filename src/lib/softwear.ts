import type { ClothingType } from "@/lib/shop-utils";

/**
 * Rigged garments for the try-on (files in /public/softwear). They are made for the standard SMPL-X
 * body and moved onto the person's own body in the browser (see lib/human/rigged-fit.ts).
 * Source: github.com/TechAngelX/softwear (public/3dmodels), which states an MIT licence.
 */
export type SoftwearGarment = {
  id: string;
  title: string;
  type: ClothingType;
  gender: "men" | "women";
  /** The garment's picture is drawn for a mirrored view, so its cloth is mirrored to read correctly. */
  mirror?: boolean;
  /** A colour for places that cannot show the picture. */
  color: string;
};

export const SOFTWEAR: SoftwearGarment[] = [
  { id: "basictee", title: "Basic Tee", type: "T-Shirts", gender: "men", mirror: true, color: "#9aa7ab" },
  { id: "polotee", title: "Striped Polo", type: "Shirts", gender: "men", mirror: true, color: "#c0392b" },
  { id: "soccertee", title: "Football Shirt", type: "T-Shirts", gender: "men", mirror: true, color: "#b3202a" },
  { id: "smartshirttop", title: "Smart Shirt", type: "Shirts", gender: "men", color: "#8c93d6" },
  { id: "nycardigantop", title: "Knit Cardigan", type: "Sweaters & Hoodies", gender: "men", color: "#6b4a42" },
  { id: "woolvesttop", title: "Wool Vest", type: "Tops", gender: "men", color: "#3b6fc4" },
  { id: "baseballjacket", title: "Varsity Jacket", type: "Outerwear", gender: "men", mirror: true, color: "#b3202a" },
  { id: "leatherjacket", title: "Leather Jacket", type: "Outerwear", gender: "men", color: "#1d1d20" },
  { id: "puffajacket", title: "Puffer Vest", type: "Outerwear", gender: "men", color: "#e0b82b" },
  { id: "suitjacket", title: "Dinner Jacket", type: "Outerwear", gender: "men", color: "#1b1b1d" },
  { id: "skylinecroptee", title: "Cropped Tee", type: "T-Shirts", gender: "women", color: "#6ec2e8" },
  { id: "sunflowertee", title: "Sunflower Tee", type: "T-Shirts", gender: "women", color: "#f1ead6" },
  { id: "cableknitjumper", title: "Cable-Knit Jumper", type: "Sweaters & Hoodies", gender: "women", color: "#8a7b69" },
  { id: "mintjacket", title: "Mint Jacket", type: "Outerwear", gender: "women", color: "#cfe9e0" },
  { id: "pufferski", title: "Ski Puffer", type: "Outerwear", gender: "women", color: "#8fd0e6" },
  { id: "regenttrenchcoat", title: "Trench Coat", type: "Outerwear", gender: "women", color: "#cdb48f" },
  { id: "suedebikerjacket", title: "Suede Biker Jacket", type: "Outerwear", gender: "women", color: "#4a2f3d" },
  { id: "atldress", title: "Skater Dress", type: "Dresses", gender: "women", color: "#e6d56a" },
  { id: "azure", title: "Top and Skirt", type: "Sets & Jumpsuits", gender: "women", color: "#2f3a52" },
  { id: "mondriandress", title: "Colour-Block Dress", type: "Dresses", gender: "women", color: "#c8372f" },
  { id: "sportsoutfit", title: "Sports Set", type: "Sets & Jumpsuits", gender: "women", color: "#2b2bd6" },
];
