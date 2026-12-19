import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface SelectProps {
  disabled?: boolean;
  form?: string;
  label?: string;
  name?: string;
  options?: { label: string; value: string }[];
  required?: boolean;
  value?: string;
}

export interface SelectInstance
  extends ComponentInstance<SelectProps> {}

export declare const selectDefinition: ComponentDefinition<
  SelectProps,
  SelectInstance
>;
