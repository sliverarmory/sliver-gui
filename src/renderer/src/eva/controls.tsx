import {
  BUTTON_GROUP_CHILD,
  Button as ClassicButton,
  ButtonGroupContext,
  Card as ClassicCard,
  Chip as ClassicChip,
  Input as ClassicInput,
  Label as ClassicLabel,
  TextArea as ClassicTextArea,
  type ButtonProps,
  type InputProps,
  type LabelProps,
  type TextAreaProps,
} from "@heroui/react";
import { createElement, useContext, type ComponentProps, type JSX } from "react";
import { useEvaInterface } from "./use-eva-interface";
import "./controls.css";

export * from "@heroui/react";

const buttonVariants = {
  primary: "primary",
  secondary: "secondary",
  outline: "secondary",
  tertiary: "monolith",
  ghost: "monolith",
  danger: "emergency",
  "danger-soft": "emergency",
} as const;

const badgeVariants = {
  accent: "blue",
  danger: "emergency",
  default: "monolith",
  success: "mint",
  warning: "amber",
} as const;

// React Aria resolves slots, refs, events and render-prop classNames before
// calling render. Replace the visual component classes, retaining caller utilities.
function evaClasses(resolved: string | undefined, classic: string, eva: string): string {
  return [eva, ...(resolved ?? "").split(/\s+/).filter((name) =>
    name && name !== classic && !name.startsWith(`${classic}--`),
  )].join(" ");
}

export function Button(props: ButtonProps) {
  const eva = useEvaInterface();
  const group = useContext(ButtonGroupContext);
  if (!eva) return <ClassicButton {...props} />;
  const defaults = props[BUTTON_GROUP_CHILD] ? group : undefined;
  const variant = props.variant ?? defaults?.variant ?? "primary";
  return <ClassicButton {...props} render={(dom, state) => {
    const button = {
      ...dom,
      className: evaClasses(dom.className, "button", "eu-btn"),
      "data-variant": buttonVariants[variant],
      "data-appearance": variant,
      "data-size": props.size ?? defaults?.size ?? "md",
      "data-icon-only": props.isIconOnly || undefined,
      "data-full-width": (props.fullWidth ?? defaults?.fullWidth) || undefined,
    };
    return props.render ? props.render(button, state) : <button {...button} />;
  }} />;
}

export function Input(props: InputProps) {
  if (!useEvaInterface()) return <ClassicInput {...props} />;
  return <ClassicInput {...props} render={(dom, state) => {
    const input = { ...dom, className: evaClasses(dom.className, "input", "eu-input") };
    return props.render ? props.render(input, state) : <input {...input} />;
  }} />;
}

export function TextArea(props: TextAreaProps) {
  if (!useEvaInterface()) return <ClassicTextArea {...props} />;
  return <ClassicTextArea {...props} render={(dom, state) => {
    const textarea = { ...dom, className: evaClasses(dom.className, "textarea", "eu-textarea") };
    return props.render ? props.render(textarea, state) : <textarea {...textarea} />;
  }} />;
}

export function Label(props: LabelProps) {
  if (!useEvaInterface()) return <ClassicLabel {...props} />;
  // Let React Aria select the semantic element (e.g. a span in a select).
  return <ClassicLabel {...props} className={`eu-field-label ${props.className ?? ""}`} />;
}

function CardRoot<E extends keyof JSX.IntrinsicElements = "div">(props: ComponentProps<typeof ClassicCard<E>>) {
  if (!useEvaInterface()) return <ClassicCard<E> {...props} />;
  return <ClassicCard<E> {...props} render={(dom, state) => {
    const card = { ...dom, className: evaClasses(dom.className, "card", "eu-episode-card eva-card") };
    return props.render ? props.render(card, state) : createElement("div", card);
  }} />;
}

function CardTitle<E extends keyof JSX.IntrinsicElements = "h3">(props: ComponentProps<typeof ClassicCard.Title<E>>) {
  if (!useEvaInterface()) return <ClassicCard.Title<E> {...props} />;
  return <ClassicCard.Title<E> {...props} render={(dom, state) => {
    const title = { ...dom, className: evaClasses(dom.className, "card__title", "eu-ep-kicker") };
    return props.render ? props.render(title, state) : createElement("h3", title);
  }} />;
}

function CardDescription<E extends keyof JSX.IntrinsicElements = "p">(props: ComponentProps<typeof ClassicCard.Description<E>>) {
  if (!useEvaInterface()) return <ClassicCard.Description<E> {...props} />;
  return <ClassicCard.Description<E> {...props} render={(dom, state) => {
    const description = { ...dom, className: evaClasses(dom.className, "card__description", "eu-inline-meta") };
    return props.render ? props.render(description, state) : createElement("p", description);
  }} />;
}

export const Card = Object.assign(CardRoot, {
  Root: CardRoot,
  Header: ClassicCard.Header,
  Title: CardTitle,
  Description: CardDescription,
  Content: ClassicCard.Content,
  Footer: ClassicCard.Footer,
});

function Badge<E extends keyof JSX.IntrinsicElements = "span">(props: ComponentProps<typeof ClassicChip<E>>) {
  if (!useEvaInterface()) return <ClassicChip<E> {...props} />;
  return <ClassicChip<E> {...props} render={(dom, state) => {
    const badge = {
      ...dom,
      className: evaClasses(dom.className, "chip", "eu-badge"),
      "data-variant": badgeVariants[props.color ?? "default"],
      "data-size": props.size ?? "md",
    };
    return props.render ? props.render(badge, state) : createElement("span", badge);
  }} />;
}

export const Chip = Object.assign(Badge, { Root: Badge, Label: ClassicChip.Label });
