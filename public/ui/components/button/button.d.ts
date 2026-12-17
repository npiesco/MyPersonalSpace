import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface ButtonProps {
  disabled?: boolean;
  label?: string;
}

export interface ButtonInstance
  extends ComponentInstance<ButtonProps> {}

export declare const buttonDefinition: ComponentDefinition<
  ButtonProps,
  ButtonInstance
>;
