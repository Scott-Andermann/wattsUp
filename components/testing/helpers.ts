import type { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';

/** `render` is async under React Native Testing Library 14. */
export type Rendered = Awaited<ReturnType<typeof render>>;

/**
 * One host node of the rendered tree. `toJSON` erases the component boundary,
 * so a `Path` arrives as `RNSVGPath` and a `Switch` as `RCTSwitch`.
 */
export type HostNode = {
  type: string;
  props: Record<string, unknown>;
  children: HostNode[] | null;
};

/**
 * Resolve a `style` prop of unknown shape into one flat object. Component style
 * props arrive as arrays with `null` holes, and view and text styles are read
 * off the same node often enough to be worth merging the two.
 */
export function flattenStyle(style: unknown): ViewStyle & TextStyle {
  return (
    StyleSheet.flatten(style as StyleProp<ViewStyle & TextStyle>) ??
    ({} as ViewStyle & TextStyle)
  );
}

/** The flattened style of the single node a component renders as its root. */
export function rootStyle(view: Rendered): ViewStyle & TextStyle {
  const root = view.toJSON();
  if (!root || Array.isArray(root)) {
    throw new Error('expected the component to render exactly one root node');
  }
  return flattenStyle(root.props.style);
}

/** Every host node of a given native type, in render order. */
export function hostNodes(view: Rendered, type: string): HostNode[] {
  const found: HostNode[] = [];

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const host = node as HostNode;
    if (host.type === type) found.push(host);
    walk(host.children);
  };

  walk(view.toJSON());
  return found;
}
