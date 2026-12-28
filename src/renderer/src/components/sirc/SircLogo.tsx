import logo from "../../assets/sirc/sirc-logo.png";
import "./sirc-logo.css";

/** Decorative emblem; the adjacent sIRC label supplies its accessible name. */
export function SircLogo(): React.JSX.Element {
  return <img className="sirc-logo" data-sirc-logo="true" src={logo}
    width={24} height={24} alt="" aria-hidden="true" draggable={false} />;
}
