import type { Plugin } from "vite";

export function narrowRangeCalendarSelectors(source: string): string;
export function narrowSlotInvalidationSelectors(source: string): string;
export function isApplicationStylesheet(id: string): boolean;
export function cssInvalidationPlugin(): Plugin;
