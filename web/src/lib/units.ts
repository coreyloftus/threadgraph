import { useEffect, useState } from "react";

export type Unit = "cm" | "in";

const STORAGE_KEY = "tg.unit";
const EVENT_NAME = "tg-unit-change";

function detectDefaultUnit(): Unit {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "cm" || saved === "in") return saved;
  } catch {
    // Ignore storage access failures.
  }
  if (typeof navigator !== "undefined" && /^en-US$/i.test(navigator.language)) {
    return "in";
  }
  return "cm";
}

export function useUnit(): [Unit, (next: Unit) => void] {
  const [unit, setUnitState] = useState<Unit>(detectDefaultUnit);

  useEffect(() => {
    const onSync = () => setUnitState(detectDefaultUnit());
    window.addEventListener(EVENT_NAME, onSync);
    window.addEventListener("storage", onSync);
    return () => {
      window.removeEventListener(EVENT_NAME, onSync);
      window.removeEventListener("storage", onSync);
    };
  }, []);

  function setUnit(next: Unit) {
    setUnitState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access failures.
    }
    window.dispatchEvent(new Event(EVENT_NAME));
  }

  return [unit, setUnit];
}

export function formatLength(cm: number, unit: Unit, decimals = 1): string {
  const value = unit === "in" ? cm / 2.54 : cm;
  const rounded = Number(value.toFixed(decimals));
  return `${rounded} ${unit}`;
}

export function localizeCm(text: string, unit: Unit): string {
  if (unit === "cm") return text;
  return text.replace(/(\d+(?:\.\d+)?)\s?cm\b/gi, (_, raw: string) => {
    const inches = Number(raw) / 2.54;
    return `${Number(inches.toFixed(1))} in`;
  });
}
