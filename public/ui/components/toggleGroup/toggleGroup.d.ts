import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface ToggleGroupProps {
  options?: { label: string; value: string }[];
  type?: "single" | "multiple";
  value?: string | string[];
}

export interface ToggleGroupInstance
  extends ComponentInstance<ToggleGroupProps> {}

export declare const toggleGroupDefinition: ComponentDefinition<
  ToggleGroupProps,
  ToggleGroupInstance
>;
