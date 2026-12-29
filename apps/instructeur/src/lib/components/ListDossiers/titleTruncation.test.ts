import { expect, test } from "vitest";
import { truncateTitle } from "./titleTruncation.ts";

const upTo = (length: number) => (text: string) => text.length <= length;

test("a title that fits is left untouched", () => {
  expect(truncateTitle("50 - travaux sur haies", "001", upTo(26))).toBe(
    "50 - travaux sur haies 001",
  );
});

test("a long title keeps the most whole words that fit, then its number", () => {
  const name = "Effarouchement_grues cendrées en Camargue_2026-2027";
  expect(truncateTitle(name, "001", upTo(40))).toBe("Effarouchement_grues cendrées (...)\u00A0001");
  expect(truncateTitle(name, "001", upTo(42))).toBe(
    "Effarouchement_grues cendrées en (...)\u00A0001",
  );
});

test("a first word too long to fit is cut without splitting a character", () => {
  expect(truncateTitle("Effarouchement_grues", "001", upTo(16))).toBe("Effaro (...)\u00A0001");
  expect(truncateTitle("🦅🦅🦅🦅🦅🦅🦅🦅", "001", upTo(15))).toBe("🦅🦅 (...)\u00A0001");
});

test("the number is kept even when nothing fits", () => {
  expect(truncateTitle("Babiaud", "004", () => false)).toBe("(...)\u00A0004");
});
