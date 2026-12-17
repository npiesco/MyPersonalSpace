export interface ComponentInstance<
  Props extends object = Record<string, unknown>,
> {
  update(props?: Partial<Props>): void;
  destroy(): void;
}

export interface ComponentDefinition<
  Props extends object = Record<string, unknown>,
  Instance extends ComponentInstance<Props> = ComponentInstance<Props>,
> {
  readonly defaults?: Readonly<Partial<Props>>;
  mount(container: Element, props?: Props): Instance;
}

export declare function getInstance(
  container: Element,
): ComponentInstance | undefined;
export declare function mount<
  Props extends object,
  Instance extends ComponentInstance<Props>,
>(
  definition: ComponentDefinition<Props, Instance>,
  container: Element,
  props?: Props,
): Instance;
export declare function unmount(container: Element): boolean;
export declare function update<Props extends object>(
  container: Element,
  props?: Partial<Props>,
): ComponentInstance<Props>;
