import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface DrawerProps {
  body?: string | Node | ((document: Document) => Node);
  title?: string;
}

export interface DrawerInstance
  extends ComponentInstance<DrawerProps> {
  open(...args: unknown[]): unknown;
  close(...args: unknown[]): unknown;
}

export declare const drawerDefinition: ComponentDefinition<
  DrawerProps,
  DrawerInstance
>;
