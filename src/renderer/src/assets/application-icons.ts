import type { ResolvedApplicationIcon } from "../../../shared/application-settings-contracts";
import dark from "../../../../build/icon1a-dark.png";
import light from "../../../../build/icon1a-light.png";
import passion from "../../../../build/passion.png";

export const applicationIcons = { dark, light, passion } satisfies Record<ResolvedApplicationIcon, string>;
