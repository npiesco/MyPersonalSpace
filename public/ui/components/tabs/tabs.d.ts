import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface TabsProps {
  activeIndex?: number;
  tabs?: { label: string; content: string | Node | ((document: Document) => Node) }[];
}

export interface TabsInstance
  extends ComponentInstance<TabsProps> {}

export declare const tabsDefinition: ComponentDefinition<
  TabsProps,
  TabsInstance
>;
