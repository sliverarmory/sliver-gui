import { createContext, useContext } from "react";
import type { ApplicationInterfaceStyle } from "../../../shared/application-settings-contracts";

export const InterfaceStyleContext = createContext<ApplicationInterfaceStyle>("classic");

export function useEvaInterface(): boolean {
  return useContext(InterfaceStyleContext) === "eva";
}
