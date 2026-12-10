import type { GarmentInput } from "../domain/types.js";

export type SizeOption = {
  label: string;
  pitToPitCm?: number;
  lengthCm?: number;
  sleeveCm?: number;
  waistCm?: number;
  riseCm?: number;
  hemOpeningCm?: number;
  euSize?: number;
};

export type ShopItem = {
  id: string;
  brand: string;
  price: string;
  pitch: string;
  slider?: {
    field: "pitToPitCm" | "waistCm";
    label: string;
    min: number;
    max: number;
    step: number;
  };
  sizes: SizeOption[];
  garment: GarmentInput;
};

export const shopRack: ShopItem[] = [
  {
    id: "navy-blazer",
    brand: "Atelier Archive",
    price: "$295",
    pitch:
      "Drag chest width from Size S (57 cm) to XL (60.5 cm) and watch sweater layering edges snap on live.",
    slider: {
      field: "pitToPitCm",
      label: "Chest width (laid flat)",
      min: 55,
      max: 64,
      step: 0.5,
    },
    sizes: [
      { label: "S", pitToPitCm: 57, lengthCm: 72, sleeveCm: 62 },
      { label: "M", pitToPitCm: 58.5, lengthCm: 73, sleeveCm: 63 },
      { label: "L", pitToPitCm: 59.5, lengthCm: 74, sleeveCm: 64 },
      { label: "XL", pitToPitCm: 60.5, lengthCm: 75, sleeveCm: 65 },
    ],
    garment: {
      name: "Navy Unstructured Blazer",
      slot: "outerwear",
      category: "blazer",
      primaryColor: "navy",
      fabric: "hopsack wool",
      fabricWeight: "mid",
      pattern: "solid",
      fit: "regular",
      formality: 4,
      waterResistant: false,
      styleTags: ["tailored", "smart"],
      occasions: ["work", "date_night", "smart_casual", "formal"],
      weatherBands: ["cool", "mild"],
      pitToPitCm: 57,
      lengthCm: 72,
      sleeveCm: 62,
      available: true,
    },
  },
  {
    id: "camel-bomber",
    brand: "Mercer Goods",
    price: "$340",
    pitch:
      "Cropped 64 cm length earns a rule-of-thirds proportion match with high-rise chinos.",
    slider: {
      field: "pitToPitCm",
      label: "Chest width (laid flat)",
      min: 55,
      max: 64,
      step: 0.5,
    },
    sizes: [
      { label: "S", pitToPitCm: 56.5, lengthCm: 63, sleeveCm: 62 },
      { label: "M", pitToPitCm: 58.5, lengthCm: 64, sleeveCm: 63 },
      { label: "L", pitToPitCm: 60.5, lengthCm: 65, sleeveCm: 64 },
      { label: "XL", pitToPitCm: 62.5, lengthCm: 66, sleeveCm: 65 },
    ],
    garment: {
      name: "Camel Suede Bomber",
      slot: "outerwear",
      category: "bomber",
      primaryColor: "camel",
      fabric: "suede",
      fabricWeight: "mid",
      pattern: "solid",
      fit: "cropped",
      formality: 3,
      waterResistant: false,
      styleTags: ["minimal", "heritage"],
      occasions: ["casual", "smart_casual", "date_night"],
      weatherBands: ["cool", "mild"],
      pitToPitCm: 60.5,
      lengthCm: 64,
      sleeveCm: 64,
      available: true,
    },
  },
  {
    id: "espresso-turtleneck",
    brand: "Loom & Co.",
    price: "$145",
    pitch:
      "Tests both directions at once: fits over your base tees AND under your coats.",
    slider: {
      field: "pitToPitCm",
      label: "Chest width (laid flat)",
      min: 52,
      max: 60,
      step: 0.5,
    },
    sizes: [
      { label: "S", pitToPitCm: 53.5, lengthCm: 66, sleeveCm: 62 },
      { label: "M", pitToPitCm: 55.5, lengthCm: 68, sleeveCm: 63 },
      { label: "L", pitToPitCm: 57.5, lengthCm: 69, sleeveCm: 64 },
      { label: "XL", pitToPitCm: 59.5, lengthCm: 71, sleeveCm: 65 },
    ],
    garment: {
      name: "Espresso Merino Turtleneck",
      slot: "mid_layer",
      category: "turtleneck",
      primaryColor: "brown",
      fabric: "merino wool",
      fabricWeight: "mid",
      pattern: "solid",
      fit: "regular",
      formality: 3,
      waterResistant: false,
      styleTags: ["minimal", "tailored"],
      occasions: ["work", "date_night", "smart_casual"],
      weatherBands: ["cold", "cool"],
      pitToPitCm: 55.5,
      lengthCm: 68,
      sleeveCm: 63,
      available: true,
    },
  },
  {
    id: "stone-overshirt",
    brand: "Sunroom Mill",
    price: "$165",
    pitch: "Lightweight warm-weather layer designed to bridge mild and warm days.",
    slider: {
      field: "pitToPitCm",
      label: "Chest width (laid flat)",
      min: 55,
      max: 64,
      step: 0.5,
    },
    sizes: [
      { label: "S", pitToPitCm: 56.5, lengthCm: 70, sleeveCm: 62 },
      { label: "M", pitToPitCm: 58.5, lengthCm: 71, sleeveCm: 63 },
      { label: "L", pitToPitCm: 60.5, lengthCm: 72, sleeveCm: 64 },
    ],
    garment: {
      name: "Stone Linen Overshirt",
      slot: "outerwear",
      category: "overshirt",
      primaryColor: "cream",
      fabric: "linen",
      fabricWeight: "light",
      pattern: "solid",
      fit: "relaxed",
      formality: 2,
      waterResistant: false,
      styleTags: ["relaxed", "summer"],
      occasions: ["casual", "smart_casual", "date_night"],
      weatherBands: ["mild", "warm", "hot"],
      pitToPitCm: 58.5,
      lengthCm: 71,
      sleeveCm: 63,
      available: true,
    },
  },
  {
    id: "charcoal-summer-trousers",
    brand: "Tailor Studio",
    price: "$190",
    pitch: "Lightweight tropical wool trousers built to close warm-weather work and formal gaps.",
    slider: {
      field: "waistCm",
      label: "Waist (laid flat)",
      min: 38,
      max: 46,
      step: 0.5,
    },
    sizes: [
      { label: "30", waistCm: 39, riseCm: 30, hemOpeningCm: 20 },
      { label: "32", waistCm: 41.5, riseCm: 31, hemOpeningCm: 20.5 },
      { label: "34", waistCm: 44, riseCm: 31.5, hemOpeningCm: 21 },
    ],
    garment: {
      name: "Charcoal Tropical Wool Trousers",
      slot: "bottom",
      category: "trousers",
      primaryColor: "charcoal",
      fabric: "tropical wool",
      fabricWeight: "light",
      pattern: "solid",
      fit: "relaxed",
      formality: 4,
      waterResistant: false,
      styleTags: ["tailored"],
      occasions: ["work", "date_night", "smart_casual", "formal"],
      weatherBands: ["mild", "warm", "hot"],
      waistCm: 41.5,
      riseCm: 31,
      hemOpeningCm: 20.5,
      inseamCm: 78,
      available: true,
    },
  },
  {
    id: "black-derbies",
    brand: "Northampton Craft",
    price: "$260",
    pitch: "Formal footwear that pairs with wool trousers and bridges dressy occasions.",
    sizes: [
      { label: "EU 42", euSize: 42 },
      { label: "EU 43", euSize: 43 },
      { label: "EU 44", euSize: 44 },
    ],
    garment: {
      name: "Black Calfskin Derbies",
      slot: "footwear",
      category: "derbies",
      primaryColor: "black",
      fabric: "calfskin leather",
      fabricWeight: "mid",
      pattern: "solid",
      fit: "regular",
      formality: 4,
      waterResistant: true,
      styleTags: ["tailored", "classic"],
      occasions: ["work", "date_night", "smart_casual", "formal"],
      weatherBands: ["cold", "cool", "mild", "warm"],
      euSize: 43,
      available: true,
    },
  },
];
