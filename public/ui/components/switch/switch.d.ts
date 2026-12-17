import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface SwitchProps {
  checked?: boolean;
  disabled?: boolean;
  form?: string;
  label?: string;
  name?: string;
  required?: boolean;
  value?: string;
}

export interface SwitchInstance
  extends ComponentInstance<SwitchProps> {}

export declare const switchDefinition: ComponentDefinition<
  SwitchProps,
  SwitchInstance
>;
