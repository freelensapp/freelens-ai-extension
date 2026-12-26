import { Renderer } from "@freelensapp/extensions";
import svgIcon from "../../icons/extension-icon.svg?raw";

import type { ComponentProps } from "react";

const {
  Component: { Icon },
} = Renderer;

export const FreeLensAiIcon = (props: ComponentProps<typeof Icon>) => {
  return <Icon {...props} svg={svgIcon} />;
};
