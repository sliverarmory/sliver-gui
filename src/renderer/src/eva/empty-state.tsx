import { EmptyState as ClassicEmptyState } from "@heroui-pro/react/empty-state";
import { createElement, type ComponentProps, type JSX } from "react";
import { useEvaInterface } from "./use-eva-interface";
import "./controls.css";

function EmptyStateRoot<E extends keyof JSX.IntrinsicElements = "div">(props: ComponentProps<typeof ClassicEmptyState<E>>) {
  if (!useEvaInterface()) return <ClassicEmptyState<E> {...props} />;
  return <ClassicEmptyState<E> {...props} render={(dom, state) => {
    const panel = { ...dom, className: `eu-monolith-card eva-empty-state ${props.className ?? ""}` };
    return props.render ? props.render(panel, state) : createElement("div", panel);
  }} />;
}

function EmptyStateTitle(props: ComponentProps<typeof ClassicEmptyState.Title>) {
  if (!useEvaInterface()) return <ClassicEmptyState.Title {...props} />;
  return <ClassicEmptyState.Title {...props} className={`eu-mono-label ${props.className ?? ""}`} />;
}

function EmptyStateDescription(props: ComponentProps<typeof ClassicEmptyState.Description>) {
  if (!useEvaInterface()) return <ClassicEmptyState.Description {...props} />;
  return <ClassicEmptyState.Description {...props} className={`eu-inline-meta ${props.className ?? ""}`} />;
}

export const EmptyState = Object.assign(EmptyStateRoot, {
  Root: EmptyStateRoot,
  Header: ClassicEmptyState.Header,
  Media: ClassicEmptyState.Media,
  Title: EmptyStateTitle,
  Description: EmptyStateDescription,
  Content: ClassicEmptyState.Content,
});
