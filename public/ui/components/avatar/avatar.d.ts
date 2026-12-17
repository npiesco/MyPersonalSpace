import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface AvatarProps {
  alt?: string;
  fallback?: string;
  src?: string;
}

export interface AvatarInstance
  extends ComponentInstance<AvatarProps> {}

export declare const avatarDefinition: ComponentDefinition<
  AvatarProps,
  AvatarInstance
>;
