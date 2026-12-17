import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface BadgeProps {
  text?: string;
  variant?: string;
}

export interface BadgeInstance
  extends ComponentInstance<BadgeProps> {}

export declare const badgeDefinition: ComponentDefinition<
  BadgeProps,
  BadgeInstance
>;
