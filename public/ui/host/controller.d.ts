import type { ComponentDefinition, ComponentInstance } from "../runtime.js";

export interface HostSlot {
  name: string;
  prop: string;
  carrier?: HTMLElement;
  owner?: string;
}
export interface HostOptions<Props extends object = Record<string, unknown>> {
  props?: Props;
  on?: Record<string, (event: CustomEvent<any>) => void>;
  slots?: readonly HostSlot[];
}
export interface HostBinding<Props extends object, Instance extends ComponentInstance<Props>> {
  readonly host: HTMLElement | undefined;
  readonly definition: ComponentDefinition<Props, Instance> | undefined;
  readonly instance: Instance | undefined;
  readonly slotHosts: Readonly<Record<string, HTMLElement>>;
  readonly disposed: boolean;
  update(options?: HostOptions<Props> & { host?: HTMLElement; definition?: ComponentDefinition<Props, Instance> }): HostBinding<Props, Instance>;
  destroy(): void;
}
export declare function bindHost<Props extends object, Instance extends ComponentInstance<Props>>(
  host: HTMLElement,
  definition: ComponentDefinition<Props, Instance>,
  options?: HostOptions<Props>,
): HostBinding<Props, Instance>;
