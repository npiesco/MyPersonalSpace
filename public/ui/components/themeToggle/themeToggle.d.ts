import type {
  ComponentDefinition,
  ComponentInstance,
} from "../../runtime.js";

export interface ThemeToggleProps {
  restoreOnDestroy?: boolean;
  readTheme?: () => string;
  restoreTheme?: () => void;
  themes?: string[];
  writeTheme?: (theme: string) => void;
}

export interface ThemeToggleInstance
  extends ComponentInstance<ThemeToggleProps> {}

export declare const themeToggleDefinition: ComponentDefinition<
  ThemeToggleProps,
  ThemeToggleInstance
>;
