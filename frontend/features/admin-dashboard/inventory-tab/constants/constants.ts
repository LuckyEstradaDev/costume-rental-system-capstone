import type {OutfitBranch} from "../types/IOutfit";
import {SIZE_ORDER} from "@/lib/size";

export const OUTFIT_BRANCH_LABELS: Record<OutfitBranch, string> = {
  main: "Main Branch",
  stadium: "Stadium Branch",
};

export const OUTFIT_BRANCHES = Object.entries(OUTFIT_BRANCH_LABELS).map(
  ([value, label]) => ({value: value as OutfitBranch, label}),
);

export function getOutfitBranchLabel(branch?: OutfitBranch | "" | null) {
  return branch ? OUTFIT_BRANCH_LABELS[branch] : undefined;
}

export function normalizeOutfitBranch(
  branch?: OutfitBranch | "" | null,
): OutfitBranch | undefined {
  return branch === "main" || branch === "stadium" ? branch : undefined;
}

export const FABRIC_TYPES = [
  "Satin",
  "Chiffon",
  "Tulle",
  "Lace",
  "Organza",
  "Crepe",
  "Jusi",
  "Piña-Jusi",
  "Piña",
  "Linen",
  "Polyester Jusi",
  "Sinamay",
];

export const COLORS = [
  "Black",
  "White",
  "Gray",
  "Silver",
  "Charcoal",
  "Navy",
  "Blue",
  "Light Blue",
  "Sky Blue",
  "Royal Blue",
  "Teal",
  "Turquoise",
  "Green",
  "Olive",
  "Lime",
  "Mint",
  "Yellow",
  "Gold",
  "Orange",
  "Coral",
  "Red",
  "Maroon",
  "Burgundy",
  "Pink",
  "Rose",
  "Purple",
  "Lavender",
  "Violet",
  "Brown",
  "Tan",
  "Beige",
  "Khaki",
  "Cream",
  "Ivory",
  "Mustard",
  "Peach",
  "Rust",
  "Camel",
  "Chocolate",
  "Denim",
  "Multicolor",
];

const COLOR_VALUES: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  gray: "#808080",
  silver: "#c0c0c0",
  charcoal: "#36454f",
  navy: "#000080",
  blue: "#0000ff",
  "light blue": "#add8e6",
  "sky blue": "#87ceeb",
  "royal blue": "#4169e1",
  teal: "#008080",
  turquoise: "#40e0d0",
  green: "#008000",
  olive: "#808000",
  lime: "#00ff00",
  mint: "#98ff98",
  yellow: "#ffff00",
  gold: "#ffd700",
  orange: "#ffa500",
  coral: "#ff7f50",
  red: "#ff0000",
  maroon: "#800000",
  burgundy: "#800020",
  pink: "#ffc0cb",
  rose: "#ff007f",
  purple: "#800080",
  lavender: "#e6e6fa",
  violet: "#ee82ee",
  brown: "#a52a2a",
  tan: "#d2b48c",
  beige: "#f5f5dc",
  khaki: "#f0e68c",
  cream: "#fffdd0",
  ivory: "#fffff0",
  mustard: "#ffdb58",
  peach: "#ffdab9",
  rust: "#b7410e",
  camel: "#c19a6b",
  chocolate: "#7b3f00",
  denim: "#1560bd",
  multicolor: "#9ca3af",
};

export const getColorValue = (color: string) => {
  const normalizedColor = color.trim().toLowerCase();
  if (COLOR_VALUES[normalizedColor]) return COLOR_VALUES[normalizedColor];
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim())) return color.trim();
  return "#9ca3af";
};

export const CATEGORIES = [
  "Barong",
  "Gown",
  "Suit",
  "Dress",
  "Cocktail Dress",
  "Debut Gown",
  "Kids",
  "Wedding Gown",
  "Bridesmaid Dress",
  "Flower Girl Dress",
  "Coat and Tie",
  "Tuxedo",
  "Filipiniana",
  "Costume",
];
export const SIZES = SIZE_ORDER;
