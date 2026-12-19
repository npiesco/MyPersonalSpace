import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface SliderProps {
  disabled?: boolean;
  form?: string;
  label?: string;
  max?: number;
  min?: number;
  name?: string;
  required?: boolean;
  step?: number;
  value?: number;
}

export interface SliderInstance
  extends ComponentInstance<SliderProps> {}

export declare const sliderDefinition: ComponentDefinition<
  SliderProps,
  SliderInstance
>;
