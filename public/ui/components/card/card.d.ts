import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface CardProps {
  badge?: { text: string; variant: string } | null;
  body?: string | Node | ((document: Document) => Node);
  eyebrow?: string;
  href?: string;
  meta?: string;
  title?: string;
}

export interface CardInstance
  extends ComponentInstance<CardProps> {}

export declare const cardDefinition: ComponentDefinition<
  CardProps,
  CardInstance
>;
