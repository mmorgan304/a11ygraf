/** Provides shared AST traversal, component binding, and function-resolution helpers. */
import type * as ESTree from "estree";
import { type JSXOpeningElementNode } from "./jsx-props.js";
export interface ComponentPropBindings {
    propsObjectName?: string;
    restName?: string;
    explicitNames: Map<string, string>;
    excludedFromRest: Set<string>;
    derivedRests?: Map<string, Set<string>>;
}
/** Maps a props parameter to its object, rest, and explicitly destructured local bindings. */
export declare function getComponentPropBindings(parameter: ESTree.Node): ComponentPropBindings | null;
/** Adds direct destructuring aliases of the component's props object or rest binding. */
export declare function addLocalPropBindings(body: ESTree.Node, bindings: ComponentPropBindings): void;
export declare function walkASTNodes(root: unknown, visit: (node: Record<string, unknown>) => boolean | void): void;
export declare function getStaticJSXAttributeString(openingElement: JSXOpeningElementNode, name: string): string | undefined;
export declare function getJSXOpeningElements(node: ESTree.Node): JSXOpeningElementNode[];
export declare function getComponentReturnStatements(body: ESTree.Node): ESTree.ReturnStatement[];
/** Extracts a supported function node from a declaration, variable, or wrapper call (e.g. forwardRef/memo). */
export declare function getFunctionNode(defNode: ESTree.Node | null | undefined): ESTree.Function | null;
