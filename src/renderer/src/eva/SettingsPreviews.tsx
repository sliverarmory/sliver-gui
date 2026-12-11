import { useNumberFormatter } from "@react-aria/i18n";
import type { ApplicationIcon } from "../../../shared/application-settings-contracts";
import { applicationIcons } from "../assets/application-icons";
import { useApplicationSettings } from "../components/ApplicationSettingsProvider";
import { useMessages } from "../i18n/ApplicationLocaleProvider";
import { EvaHexField } from "./upstream/hex-field";
import { EvaLevelBars } from "./upstream/level-bars";
import { EvaWaveform } from "./upstream/waveform";
import "./settings-previews.css";

export function EvaIconPreview({ icon }: { readonly icon: ApplicationIcon }) {
  const { settings: copy } = useMessages();
  const automatic = useApplicationSettings()?.resolvedAppIcon ?? "dark";
  const resolved = icon === "auto" ? automatic : icon;
  return (
    <div className="eva-settings-preview">
      <EvaHexField />
      <img alt={`${copy.icon} · ${copy[resolved]}`} src={applicationIcons[resolved]} draggable={false} />
    </div>
  );
}

export function EvaMotionPreview({ reduceMotion }: { readonly reduceMotion: boolean }) {
  return (
    <div className="eva-settings-preview">
      <EvaWaveform paused={reduceMotion} />
    </div>
  );
}

// Ghostty colors and the built-in palettes are normalized to #RRGGBB.
// Linearize sRGB before combining channels for relative luminance.
function luminancePercent(color: string): number {
  const channel = (index: number) => {
    const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return Math.round(luminance * 1000) / 10;
}

export function EvaPalettePreview({ colors }: { readonly colors: readonly string[] }) {
  const { terminal: copy } = useMessages();
  const percent = useNumberFormatter({ style: "percent", maximumFractionDigits: 1 });
  const columns = colors.map((color, index) => {
    const value = luminancePercent(color);
    return {
      label: String(index).padStart(2, "0"),
      color,
      value,
      valueText: percent.format(value / 100),
    };
  });
  return <EvaLevelBars label={copy.paletteLuminance} columns={columns} />;
}
