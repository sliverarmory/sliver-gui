import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Button, Dropdown, Label } from "../eva/controls";
import { useState } from "react";

import { useShellText } from "../i18n/shell-copy";

type DeploymentDestination = "cloud" | "local";

export interface DeploymentDestinationHeadingProps {
  readonly current: DeploymentDestination;
  readonly title: string;
  readonly onSelect: (destination: DeploymentDestination) => void;
}

export function DeploymentDestinationHeading({ current, title, onSelect }: DeploymentDestinationHeadingProps): React.JSX.Element {
  const t = useShellText();
  const [isOpen, setIsOpen] = useState(false);
  const cloudLabel = current === "cloud" ? title : t("cloudDeployment");
  const localLabel = current === "local" ? title : t("localDeployment");

  return (
    <h1 className="text-2xl font-semibold tracking-tight">
      <Dropdown isOpen={isOpen} onOpenChange={setIsOpen}>
        <Button className="-ml-2 gap-2 rounded-xl px-2 text-2xl font-semibold tracking-tight text-foreground" variant="ghost">
          {title}
          <FontAwesomeIcon aria-hidden icon={faChevronDown} className="size-3 shrink-0 text-muted" />
        </Button>
        <Dropdown.Popover className="min-w-56" placement="bottom start">
          <Dropdown.Menu
            aria-label={t("chooseDeploymentDestination")}
            selectedKeys={new Set([current])}
            selectionMode="single"
            onAction={(key) => {
              setIsOpen(false);
              if ((key === "cloud" || key === "local") && key !== current) onSelect(key);
            }}
          >
            <Dropdown.Item id="cloud" textValue={cloudLabel}>
              <Dropdown.ItemIndicator className="text-accent" />
              <Label>{cloudLabel}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="local" textValue={localLabel}>
              <Dropdown.ItemIndicator className="text-accent" />
              <Label>{localLabel}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </h1>
  );
}
