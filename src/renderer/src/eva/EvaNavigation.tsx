import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { faGear } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Heading, Tree, TreeItem, TreeItemContent } from "react-aria-components";
import type { ReactNode } from "react";

export interface NavigationDestination {
  id: string;
  label: string;
  icon: IconDefinition;
  count?: string | undefined;
  isCurrent: boolean;
  isDisabled: boolean;
  onAction: () => void;
}

interface EvaNavigationGroup {
  name: string;
  heading?: string | undefined;
  items: readonly NavigationDestination[];
}

/** Present the workspace's navigation model inside the responsive desktop rail or mobile sheet. */
export function EvaNavigation({ title, subtitle, groups, compact, footer, settingsLabel, settingsCurrent, onSettings }: {
  title: string;
  subtitle: string;
  groups: readonly EvaNavigationGroup[];
  compact: boolean;
  footer: ReactNode;
  settingsLabel: string;
  settingsCurrent: boolean;
  onSettings: () => void;
}): React.JSX.Element {
  return <>
    <Heading slot="title" className="sr-only">{title}</Heading>
    {!compact && <header className="eva-masthead">
      <div className="eva-masthead__name">Sliver <span>Desktop</span></div>
      <p>{subtitle}</p>
    </header>}
    <nav aria-label={title} className="eva-navigation" data-compact={compact}>
      {groups.map((group) => (
        <div key={group.name} className="eva-navigation__group">
          {group.heading && <p aria-hidden="true" className="eva-navigation__heading">{group.heading}</p>}
          <Tree aria-label={group.name} items={group.items}>
            {(item) => (
              <TreeItem id={item.id} textValue={item.label} aria-label={item.label}
                isDisabled={item.isDisabled} onAction={item.onAction} className="eva-navigation__item">
                <TreeItemContent>
                  <span className="eva-navigation__link" aria-current={item.isCurrent ? "page" : undefined}
                    title={compact ? item.label : undefined}>
                    <FontAwesomeIcon icon={item.icon} aria-hidden="true" />
                    <span className="eva-navigation__label">{item.label}</span>
                    {item.count && <span className="eu-badge eva-navigation__count">{item.count}</span>}
                  </span>
                </TreeItemContent>
              </TreeItem>
            )}
          </Tree>
        </div>
      ))}
    </nav>
    <footer className="eva-navigation__footer" data-compact={compact}>
      <button aria-label={settingsLabel} aria-current={settingsCurrent ? "page" : undefined}
        className="eva-navigation__settings" type="button" onClick={onSettings} title={compact ? settingsLabel : undefined}>
        <FontAwesomeIcon icon={faGear} aria-hidden="true" />
        <span>{settingsLabel}</span>
      </button>
      {footer}
    </footer>
  </>;
}
