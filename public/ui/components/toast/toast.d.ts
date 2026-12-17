import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface ToastProps {
  durationMs?: number;
  message?: string;
  triggerLabel?: string;
}

export interface ToastInstance
  extends ComponentInstance<ToastProps> {
  show(...args: unknown[]): unknown;
}

export declare const toastDefinition: ComponentDefinition<
  ToastProps,
  ToastInstance
>;
